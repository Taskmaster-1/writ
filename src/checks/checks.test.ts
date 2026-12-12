import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Check, checkSchema, verifyCheck } from "./index";

const context = { root: "", runId: crypto.randomUUID() };
const artifact: Check = {
  kind: "file-json",
  path: "{runId}.json",
  assertions: [
    { path: "", type: "object" },
    { path: "rows", type: "array" },
    { path: "rows.length", equals: 1 },
    { path: "rows.0.valid", equals: true },
    { path: "error", equals: null },
  ],
};
const remote: Check = {
  kind: "https-json",
  url: "https://example.test/check?key=private",
  assertions: [{ path: "released", equals: true }],
};

test("the operator must specify a bounded check with exactly one predicate per assertion", () => {
  const bad = [
    { ...artifact, passed: true },
    { ...artifact, assertions: [] },
    { ...artifact, assertions: [{ path: "id", equals: Number.MAX_SAFE_INTEGER + 1 }] },
    { ...artifact, assertions: Array(33).fill({ path: "", type: "number" }) },
    { ...artifact, assertions: [{ path: "", type: "string", equals: "hi" }] },
    { ...artifact, assertions: [{ path: "a..b", equals: 1 }] },
    { ...remote, url: "http://example.test" },
    { ...remote, url: "https://user:pass@example.test" },
    { ...remote, url: "https://example.test/{runId}" },
    { ...artifact, path: "/tmp/external" },
    { ...artifact, path: "folder/../external" },
    { ...artifact, path: "folder/{agent}" },
    { kind: "file-sha256", path: "file", sha256: "1234" },
  ];
  for (const invalid of bad) expect(checkSchema.safeParse(invalid).success).toBe(false);
});

describe("local observations", () => {
  let target: string;
  beforeEach(async () => {
    context.root = await mkdtemp(join(tmpdir(), "writ-checks-"));
    target = join(context.root, `${context.runId}.json`);
  });
  afterEach(async () => {
    await rm(context.root, { recursive: true, force: true });
  });

  test("a run verifies only its own artifact, with all assertions required", async () => {
    await writeFile(target, '{"rows":[{"valid":true}],"error":null}');
    const evidence = await verifyCheck(artifact, context);
    expect(evidence.status).toBe("passed");
    expect(evidence.digest).toMatch(/^[a-f0-9]{64}$/);
    const otherRun = await verifyCheck(artifact, { ...context, runId: crypto.randomUUID() });
    expect(otherRun).toMatchObject({ status: "unavailable", digest: null });
    expect(otherRun.summary).not.toContain(context.root);
    await writeFile(target, '{"rows":[{"valid":"true"}],"error":null}');
    const mismatch = await verifyCheck(artifact, context);
    expect(mismatch.status).toBe("failed");
    expect(mismatch.summary).toContain("assertion 4");
    expect(mismatch.digest).not.toBe(evidence.digest);
  });

  test("malformed JSON, bad UTF-8, missing fields and incorrect types produce redacted failures", async () => {
    for (const input of [
      "private garbage",
      new Uint8Array([34, 255, 34]),
      '{"private":1}',
      '{"rows":"private"}',
      '{"rows":[{"valid":true}]}',
    ]) {
      await writeFile(target, input);
      const result = await verifyCheck(artifact, context);
      expect(result.status).toBe("failed");
      expect(result.digest).not.toBeNull();
      expect(result.summary).not.toContain("private");
    }
    await writeFile(target, "{}");
    const inherited = { ...artifact, assertions: [{ path: "__proto__", type: "object" as const }] };
    expect((await verifyCheck(inherited, context)).status).toBe("failed");
  });

  test("file checks compare the exact bytes to the operator digest", async () => {
    const sha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    const hash: Check = { kind: "file-sha256", path: "{runId}.json", sha256 };
    await writeFile(target, "abc");
    expect(await verifyCheck(hash, context)).toMatchObject({ status: "passed", digest: sha256 });
    await writeFile(target, "abc\n");
    expect((await verifyCheck(hash, context)).status).toBe("failed");
  });

  test("oversized files, symlinks and invalid run identifiers cannot supply evidence", async () => {
    await writeFile(target, new Uint8Array(1024 * 1024 + 1));
    expect((await verifyCheck(artifact, context)).summary).toContain("1 MiB");
    await symlink(target, join(context.root, "link.json"));
    const link = await verifyCheck({ ...artifact, path: "link.json" }, context);
    expect(link).toMatchObject({ status: "unavailable", digest: null });
    expect(link.summary).toContain("symlink");
    const invalid = await verifyCheck(artifact, { ...context, runId: "../invalid" });
    expect(invalid.status).toBe("unavailable");
  });
});

test("HTTPS verification reads the fixed source without redirects or credentials", async () => {
  const request = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ released: true }));
  try {
    const result = await verifyCheck(remote, context);
    expect(result.status).toBe("passed");
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0]!;
    expect(url).toBe(remote.url);
    expect(options).toMatchObject({ method: "GET", credentials: "omit", redirect: "error" });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    request.mockResolvedValue(Response.json({ released: false }));
    expect((await verifyCheck(remote, context)).status).toBe("failed");
  } finally {
    request.mockRestore();
  }
});

test("HTTPS outages and excessive bodies cannot count as evidence or expose secrets", async () => {
  const request = spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new Error(`timeout for ${remote.url}`))
    .mockResolvedValueOnce(new Response("private", { status: 502 }))
    .mockResolvedValueOnce(new Response("private", { headers: { "content-length": "2000000" } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(1024 * 1024 + 1)));
  try {
    for (let index = 0; index < 4; index++) {
      const evidence = await verifyCheck(remote, context);
      expect(evidence).toMatchObject({ status: "unavailable", digest: null });
      expect(evidence.summary).not.toContain("private");
    }
  } finally {
    request.mockRestore();
  }
});
