import { expect, test } from "bun:test";
import { type Agent, readClaude, readCodex } from "./agents";
import { evaluate, reference, schedule } from "./experiment";
import { result, saving, summarize } from "./report";
import { tasks } from "./tasks";

const task = tasks[0]!;

test("the transfer prompt contains only checked guidance, never source SQL, fixtures or control answers", async () => {
  const prompts: string[] = [];
  const reply = reference(task);
  const ask: Agent = async (role, prompt) => {
    prompts.push(prompt);
    return { ...(await reply(role, prompt)), steps: role === "teacher" ? ["learned-example"] : [] };
  };
  const { pair } = await evaluate(task, "control", ask);
  expect(prompts).toHaveLength(3);
  expect(prompts[0]).toContain(task.source.prompt);
  expect(prompts[0]).not.toContain(task.target.prompt);
  expect(prompts[1]).not.toContain("learned-example");
  expect(prompts[2]).toContain("learned-example");
  for (const p of prompts.slice(1)) {
    expect(p).toContain(task.target.prompt);
    expect(p).not.toContain(task.source.reference);
    expect(p).not.toContain(task.target.reference);
    expect(p).not.toContain(JSON.stringify(task.target.fixtures));
  }
  expect(pair.hint).toBe(true);
  expect(result(pair.writ).passed).toBe(true);
  expect(result(pair.control).passed).toBe(true);
});

test("a bad teacher is kept in the comparison without its unverified hints", async () => {
  const offered: string[] = [];
  const { pair } = await evaluate(task, "writ", async (role, prompt) => {
    if (role === "student") offered.push(prompt);
    return { model: "local", input: 91, output: 9, steps: ["unverified"], sql: "SELECT 42" };
  });
  expect(offered[0]).toBe(offered[2]);
  expect(offered[1]).toBe(offered[3]);
  expect(offered.join(" ")).not.toContain("unverified");
  expect(pair.hint).toBe(false);
  const s = summarize([pair]);
  expect(s.writ.tokens).toBe(200);
  expect(s.control.repeated).toBe(1);
  expect(s.teacher.passed).toBe(0);
  expect(s.writ.passed).toBe(0);
});

test("attempts are charged on retry, and CLI failures cannot be mislabeled as wrong answers", async () => {
  let tries = 0;
  const answer = reference(task);
  const { pair } = await evaluate(task, "writ", async (role, prompt) => {
    const r = await answer(role, prompt);
    return {
      ...r,
      input: 90,
      output: 10,
      sql: role === "student" && ++tries === 1 ? "SELECT 99" : r.sql,
    };
  });
  expect(result(pair.writ)).toMatchObject({
    first: false,
    passed: true,
    repeated: false,
    tokens: 200,
  });
  expect(result(pair.control).tokens).toBe(100);
  expect(summarize([pair]).tokenSaving).toBe(-100);
  await expect(
    evaluate(task, "control", async () => {
      throw new Error("quota");
    }),
  ).rejects.toThrow("quota");
});

test("order is reproducible and counterbalanced, and the offline harness never claims model savings", () => {
  const sorted = schedule(tasks, 81);
  expect(schedule(tasks, 81)).toEqual(sorted);
  expect(sorted.filter((p) => p.first === "writ").length).toBe(Math.ceil(tasks.length / 2));
  expect(saving(0, 0)).toBeNull();
  expect(saving(100, 70)).toBe(30);
  expect(summarize([]).targets).toBe(false);
});

test("usage includes Claude cache reads and writes and counts nested usage only once", () => {
  const msg = JSON.stringify({ sql: "select 1" });
  const raw = {
    subtype: "success",
    result: msg,
    modelUsage: { worker: {} },
    usage: {
      input_tokens: 2,
      cache_creation_input_tokens: 10,
      cache_read_input_tokens: 8,
      output_tokens: 5,
      iterations: [{ output_tokens: 5 }],
    },
  };
  expect(readClaude(JSON.stringify(raw))).toMatchObject({ input: 20, output: 5, model: "worker" });
  expect(() => readClaude(JSON.stringify({ ...raw, is_error: true }))).toThrow();
  expect(() => readClaude(JSON.stringify({ ...raw, modelUsage: { a: {}, b: {} } }))).toThrow();
  const usage = { input_tokens: 25, cached_input_tokens: 12, output_tokens: 9 };
  const lines = [
    { type: "item.completed", item: { type: "agent_message", text: msg } },
    { type: "turn.completed", usage },
  ];
  expect(readCodex(lines.map((l) => JSON.stringify(l)).join("\n"))).toMatchObject({
    input: 25,
    output: 9,
  });
  expect(() => readCodex('{"type":"turn.failed"}')).toThrow();
});
