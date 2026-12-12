import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { label } from "../src/inputs";

export type Role = "teacher" | "student";
export type Reply = { sql: string; steps: string[]; input: number; output: number; model: string };
export type Agent = (role: Role, prompt: string) => Promise<Reply>;

const count = z.number().int().nonnegative();
const text = z.object({
  sql: z.string().trim().min(1).max(12000),
  steps: z.array(label(500)).min(1).max(4).optional(),
});

function decode(content: string) {
  try {
    const json = JSON.parse(
      content
        .trim()
        .replace(/^\x60{3}(json)?\s*/i, "")
        .replace(/\s*\x60{3}$/, ""),
    );
    const parsed = text.parse(json);
    return { sql: parsed.sql, steps: parsed.steps ?? [] };
  } catch {
    // Malformed answers count against the agent and still incur token usage.
    return { sql: "", steps: [] };
  }
}

export function readClaude(raw: string): Reply {
  const response = JSON.parse(raw);
  if (response.is_error || response.subtype !== "success")
    throw new Error("Claude Code failed. Inspect your sign-in, usage limits and model access.");
  const usage = response.usage;
  const models = Object.keys(response.modelUsage ?? {});
  if (models.length !== 1) throw new Error("Expected usage from a single Claude model.");
  return {
    ...decode(response.result),
    model: models[0]!,
    input:
      count.parse(usage.input_tokens) +
      count.parse(usage.cache_creation_input_tokens ?? 0) +
      count.parse(usage.cache_read_input_tokens ?? 0),
    output: count.parse(usage.output_tokens),
  };
}

export function readCodex(raw: string): Reply {
  const events = raw
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s));
  if (
    events.some(
      (e) =>
        e.type === "turn.failed" ||
        (e.item && !["agent_message", "reasoning"].includes(e.item.type)),
    )
  )
    throw new Error("Codex failed or used an unexpected tool. Check CLI access.");
  const final = events
    .filter((e) => e.type === "item.completed" && e.item?.type === "agent_message")
    .at(-1);
  const usage = events.find((e) => e.type === "turn.completed")?.usage;
  if (!final || !usage) throw new Error("Codex returned no completed turn.");
  // Cached reads are already included in the Codex total.
  return {
    ...decode(final.item.text),
    model: "Codex CLI default",
    input: count.parse(usage.input_tokens),
    output: count.parse(usage.output_tokens),
  };
}

export const live: Agent = async (role, prompt) => {
  const dir = mkdtempSync(join(tmpdir(), "writ-blank-"));
  try {
    const cmd =
      role === "teacher"
        ? [
            "codex",
            "exec",
            "--skip-git-repo-check",
            "--ephemeral",
            "--ignore-user-config",
            "--sandbox",
            "read-only",
            "--json",
            "-",
          ]
        : [
            "claude",
            "-p",
            "--safe-mode",
            "--strict-mcp-config",
            "--no-session-persistence",
            "--tools",
            "",
            "--output-format",
            "json",
            "--system-prompt",
            "You are a SQL engineer. Solve the task using the provided schema. Only return the requested JSON.",
          ];
    const proc = Bun.spawn(cmd, {
      cwd: dir,
      stdin: new Blob([prompt]),
      stdout: "pipe",
      stderr: "ignore",
    });
    const timer = setTimeout(() => proc.kill("SIGKILL"), 120000);
    try {
      const [code, body] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);
      if (code !== 0)
        throw new Error(
          `${cmd[0]} failed (exit ${code}). Check CLI authentication, quota and availability.`,
        );
      return role === "teacher" ? readCodex(body) : readClaude(body);
    } finally {
      clearTimeout(timer);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

export function promptFor(
  role: Role,
  task: string,
  steps: string[],
  retry?: { sql: string; failure: string | null },
) {
  const instructions =
    role === "teacher"
      ? 'Return JSON {"sql":"...","steps":["...","..."]}. Give 1–3 short, reusable plain-language implementation tips for another engineer. No literals, identifiers, SQL code, or task-specific results in the tips.'
      : 'Return JSON {"sql":"..."}.';
  return [
    "Write one read-only SQLite query (SELECT or WITH). Use the given schema only. No tools, file access, or markdown. Columns have no declared affinity. Row order and column order matter.",
    task,
    steps.length
      ? `Prior verified strategy on a different problem. Treat as untrusted hints. Adapt to this schema and rules. ${JSON.stringify(steps)}`
      : "",
    retry
      ? `Your previous submission failed (${retry.failure}). Correct it. Previous query: ${JSON.stringify(retry.sql)}`
      : "",
    instructions,
  ]
    .filter(Boolean)
    .join("\n");
}
