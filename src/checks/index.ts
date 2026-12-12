import { createHash } from "node:crypto";
import { readFile, readHttps, Unavailable } from "./read";
import { type Assertions, type Check, checkSchema } from "./schema";

export { type Check, checkSchema } from "./schema";

export type Evidence = {
  status: "passed" | "failed" | "unavailable";
  summary: string;
  digest: string | null;
};

function lookup(root: unknown, path: string) {
  let current = root;
  if (!path) return current;
  for (const part of path.split(".")) {
    if (current === null || typeof current !== "object" || !Object.hasOwn(current, part))
      return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function jsonEvidence(bytes: Uint8Array, digest: string, assertions: Assertions): Evidence {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { status: "failed", summary: "The artifact is not valid UTF-8 JSON.", digest };
  }

  for (const [index, assertion] of assertions.entries()) {
    const value = lookup(data, assertion.path);
    const name = `JSON assertion ${index + 1}`;
    if (value === undefined)
      return { status: "failed", summary: `${name} could not find the field.`, digest };
    if ("equals" in assertion) {
      if (value !== assertion.equals)
        return { status: "failed", summary: `${name} found a different value.`, digest };
    } else {
      const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
      if (type !== assertion.type)
        return { status: "failed", summary: `${name} expected type ${assertion.type}.`, digest };
    }
  }

  const total = assertions.length;
  return {
    status: "passed",
    summary: `${total} JSON ${total === 1 ? "assertion" : "assertions"} passed.`,
    digest,
  };
}

/** Only the operator supplies the source and assertions. A run supplies its ID. */
export async function verifyCheck(
  check: Check,
  context: { runId: string; root: string },
): Promise<Evidence> {
  const config = checkSchema.safeParse(check);
  if (!config.success)
    return { status: "unavailable", summary: "Invalid check configuration.", digest: null };
  const source = config.data;
  let bytes: Uint8Array;
  try {
    bytes =
      source.kind === "https-json"
        ? await readHttps(source.url)
        : await readFile(context.root, source.path, context.runId);
  } catch (error) {
    const summary =
      error instanceof Unavailable
        ? error.message
        : source.kind === "https-json"
          ? "The HTTPS source could not be read. Check availability and retry."
          : "The artifact could not be read. Check that the file exists and is readable.";
    return { status: "unavailable", summary, digest: null };
  }

  const digest = createHash("sha256").update(bytes).digest("hex");
  if (source.kind !== "file-sha256") return jsonEvidence(bytes, digest, source.assertions);
  const matched = source.sha256.toLowerCase() === digest;
  return {
    status: matched ? "passed" : "failed",
    summary: matched ? "Artifact SHA-256 matched." : "Artifact SHA-256 did not match.",
    digest,
  };
}
