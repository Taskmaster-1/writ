import { createHash } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import type { Problem } from "./tasks";

const verdict = z.strictObject({
  passed: z.boolean(),
  failure: z.enum(["wrong_result", "invalid_sql", "disallowed_sql", "resource_limit"]).nullable(),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
});

function limited() {
  return {
    passed: false,
    failure: "resource_limit",
    fingerprint: createHash("sha256").update("resource_limit").digest("hex"),
  };
}

/** Model mistakes return verdicts. A missing runtime or broken fixture aborts the benchmark. */
export async function grade(
  problem: Problem,
  sql: string,
): Promise<{ passed: boolean; failure: string | null; fingerprint: string }> {
  if (Buffer.byteLength(sql) > 32_768) return limited();
  const input = Buffer.from(JSON.stringify({ sql, fixtures: problem.fixtures }));
  if (input.byteLength > 1_048_576) throw new Error("Benchmark fixtures exceed the input limit.");
  const child = Bun.spawn(["python3", "-I", "-S", join(import.meta.dir, "grade.py")], {
    env: { PATH: process.env.PATH },
    stdin: input,
    stdout: "pipe",
    stderr: "ignore",
  });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, 5000);
  try {
    const [code, text] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    if (timedOut || child.signalCode === "SIGXCPU") return limited();
    if (code !== 0) {
      throw new Error(
        "SQLite grader failed. Check the fixtures and Python 3.11+ with sqlite3 on PATH.",
      );
    }
    const result = verdict.safeParse(JSON.parse(text));
    if (!result.success || result.data.passed !== (result.data.failure === null)) {
      throw new Error("Unexpected response from the SQLite grader.");
    }
    return result.data;
  } finally {
    clearTimeout(timeout);
  }
}
