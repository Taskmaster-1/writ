import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hash } from "../src/config";
import { Memory } from "../src/memory";
import type { AgentAPI } from "../src/types";
import { type Agent, promptFor, type Role } from "./agents";
import { grade } from "./grade";
import type { Arm, Attempt, Pair, Trial } from "./report";
import type { Problem, Task } from "./tasks";

export type Condition = "teacher" | Arm;

export function schedule(tasks: Task[], seed: number) {
  const ordered = tasks
    .map((task, i) => ({ task, block: Math.floor(i / 4), key: hash([seed, task.id]) }))
    .sort((a, b) => a.block - b.block || a.key.localeCompare(b.key));
  return ordered.map(({ task }, i) => ({
    task,
    first: (i + seed) % 2 === 0 ? ("control" as const) : ("writ" as const),
  }));
}

interface Submission {
  sql: string;
  steps: string[];
  attempt: Attempt;
}
export interface Recordings {
  teacher: Submission[];
  control: Submission[];
  writ: Submission[];
}

async function solve(
  role: Role,
  problem: Problem,
  hints: string[],
  ask: Agent,
  submissions: Submission[],
) {
  let previous: { sql: string; failure: string | null } | undefined;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const prompt = promptFor(role, problem.prompt, hints, previous);
    const { sql, steps, input, output, model } = await ask(role, prompt);
    const verdict = sql
      ? await grade(problem, sql)
      : { failure: "invalid_format", fingerprint: hash("invalid_format") };
    const failure = verdict.failure;
    submissions.push({
      sql,
      steps,
      attempt: {
        input,
        output,
        model,
        failure,
        fingerprint: verdict.fingerprint,
        answerHash: hash(sql),
      },
    });
    if (!failure) break;
    previous = { sql, failure };
  }
  return submissions.at(-1)!;
}

// The grader alone writes the outcome artifact. Neither CLI is given the artifact path,
// reference queries, fixtures, or an opportunity to publish a self-assessment.
async function record(root: string, api: AgentAPI, id: string, answer: Submission) {
  const { failure, answerHash, fingerprint } = answer.attempt;
  await Bun.write(
    join(root, `${id}.json`),
    JSON.stringify({ passed: failure === null, answerHash, fingerprint }),
  );
  const run = await api.verify({ id });
  if (run.status !== (failure === null ? "passed" : "failed"))
    throw new Error("Inconsistent Writ verification.");
  return run;
}

function elapsed(start: number, submissions: Submission[]): Trial {
  return { ms: Math.round(performance.now() - start), attempts: submissions.map((s) => s.attempt) };
}

export async function evaluate(
  task: Task,
  first: Arm,
  ask: Agent,
  log: (c: Condition) => void = () => {},
): Promise<{ pair: Pair; recordings: Recordings }> {
  const root = mkdtempSync(join(tmpdir(), "writ-pair-"));
  const memory = new Memory(
    {
      workspace: "Writ Bench",
      goals: [
        {
          id: task.id,
          title: task.title,
          description: "Pass all hidden fixtures for this SQL task family.",
          check: {
            kind: "file-json",
            path: "{runId}.json",
            assertions: [
              { path: "passed", equals: true },
              { path: "answerHash", type: "string" },
              { path: "fingerprint", type: "string" },
            ],
          },
        },
      ],
    },
    { root },
  );
  try {
    const recordings: Recordings = { teacher: [], control: [], writ: [] };
    const teacher = memory.agent("Teacher");
    const student = memory.agent("Student");
    const goal = task.id;
    log("teacher");
    const before = performance.now();
    const taught = await solve("teacher", task.source, [], ask, recordings.teacher);
    if (taught.steps.length && taught.attempt.failure === null) {
      const run = await teacher.start({
        requestId: "teach",
        goal,
        strategy: { title: task.title, steps: taught.steps },
      });
      await record(root, teacher, run.id, taught);
    }
    const setup = elapsed(before, recordings.teacher);
    let hint = false;
    async function arm(name: Arm): Promise<Trial> {
      log(name);
      const start = performance.now();
      const strategy =
        name === "writ" ? (await student.recall({ goal, limit: 1 })).strategies[0] : undefined;
      const reuse = strategy
        ? await student.reuse({ proofId: strategy.proofId, requestId: "learn" })
        : undefined;
      if (reuse) hint = true;
      const answer = await solve(
        "student",
        task.target,
        reuse?.strategy.steps ?? [],
        ask,
        recordings[name],
      );
      if (reuse) await record(root, student, reuse.id, answer);
      return elapsed(start, recordings[name]);
    }
    const one = await arm(first);
    const two = await arm(first === "control" ? "writ" : "control");
    const control = first === "control" ? one : two;
    const writ = first === "writ" ? one : two;
    const models = new Set([...control.attempts, ...writ.attempts].map((a) => a.model));
    if (models.size !== 1)
      throw new Error("Worker model changed within a pair. Do not combine runs.");
    return {
      pair: { id: task.id, title: task.title, teacher: setup, control, writ, first, hint },
      recordings,
    };
  } finally {
    memory.close();
    rmSync(root, { recursive: true, force: true });
  }
}

export function reference(task: Task): Agent {
  return async (role) => ({
    sql: (role === "teacher" ? task.source : task.target).reference,
    steps: role === "teacher" ? ["Use the reference query for the offline check."] : [],
    input: 0,
    output: 0,
    model: "offline reference",
  });
}
