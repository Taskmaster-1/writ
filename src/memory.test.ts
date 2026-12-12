import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { example } from "./config";
import { demo, exportStrategy as strategy } from "./demo";
import { init, openLocal } from "./local";
import { Memory } from "./memory";
import type { AgentAPI } from "./types";

let root: string;
let memory: Memory;
let atlas: AgentAPI;
let scout: AgentAPI;
const goal = "export";
const input = { goal, strategy, requestId: "first" };
const good = { customers: [{ email: "ada@example.org" }, { email: "lin@example.org" }] };
function output(id: string, result: unknown = good) {
  writeFileSync(join(root, "artifacts", `${id}.json`), JSON.stringify(result));
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "writ-test-"));
  mkdirSync(join(root, "artifacts"));
  memory = new Memory(example, { root });
  atlas = memory.agent("Atlas");
  scout = memory.agent("Scout");
});
afterEach(() => {
  memory.close();
  rmSync(root, { recursive: true, force: true });
});

test("a second agent can trace learned steps to independently observed bytes", async () => {
  const { id } = await atlas.start(input);
  expect((await scout.recall({ goal })).strategies).toEqual([]);
  const unavailable = await atlas.verify({ id });
  expect(unavailable).toMatchObject({
    status: "running",
    finishedAt: null,
    evidence: { status: "unavailable" },
  });
  expect((await scout.recall({ goal })).strategies).toEqual([]);
  output(id);
  const run = await atlas.verify({ id });
  expect(run.status).toBe("passed");
  const [learned] = (await scout.recall({ goal })).strategies;
  expect(learned).toMatchObject({
    ...strategy,
    passed: 1,
    failed: 0,
    agents: ["Atlas"],
    proofId: id,
  });
  expect(await scout.inspect({ id: learned!.proofId })).toEqual(run);
  expect((await scout.recall({ goal, context: "staging" })).strategies).toEqual([]);
  expect((await scout.snapshot({})).strategies).toHaveLength(1);
});

test("failures teach but cannot publish a strategy or be rewritten as success", async () => {
  const { id } = await atlas.start(input);
  output(id, { customers: [] });
  const failed = await atlas.verify({ id });
  expect(failed).toMatchObject({ status: "failed", evidence: { status: "failed" } });
  output(id);
  expect(await atlas.verify({ id })).toEqual(failed);
  const retry = await scout.start(input);
  await scout.fail({ id: retry.id, lesson: "Normalize the case before comparing emails." });
  const recall = await atlas.recall({ goal });
  expect(recall.strategies).toEqual([]);
  expect(recall.lessons).toHaveLength(2);
  expect(recall.lessons.map((l) => l.lesson)).toContain(
    "Normalize the case before comparing emails.",
  );
});

test("request keys are scoped per agent, repeated verification counts once, and only owners can finish", async () => {
  const { id } = await atlas.start(input);
  const other = await scout.start(input);
  expect(id).not.toEqual(other.id);
  await expect(atlas.start({ ...input, context: "other" })).rejects.toMatchObject({ status: 409 });
  await expect(scout.verify({ id })).rejects.toMatchObject({ status: 403 });
  await expect(scout.fail({ id, lesson: "No" })).rejects.toMatchObject({ status: 403 });
  output(id);
  const results = await Promise.all(Array.from({ length: 5 }, () => atlas.verify({ id })));
  expect(results.every((r) => r.finishedAt === results[0]?.finishedAt)).toBe(true);
  expect(await atlas.start(input)).toEqual(results[0]!);
  expect((await scout.recall({ goal })).strategies[0]?.passed).toBe(1);
});

test("only one terminal transition can win while verification reads the artifact", async () => {
  const { id } = await atlas.start(input);
  output(id);
  const [verify, fail] = await Promise.all([
    atlas.verify({ id }),
    atlas.fail({ id, lesson: "Abandoned" }),
  ]);
  expect(verify).toEqual(fail);
  expect((await atlas.snapshot({})).runs).toHaveLength(1);
});

test("ranking limits repeated votes and values independent successes and counterexamples", async () => {
  for (let i = 0; i < 10; i++) {
    const { id } = await atlas.start({ ...input, requestId: `same-${i}` });
    output(id);
    await atlas.verify({ id });
  }
  const other = { ...strategy, title: "Canonicalize before sorting" };
  for (const actor of ["A", "B", "C", "D"]) {
    const client = memory.agent(actor);
    const { id } = await client.start({ ...input, strategy: other });
    output(id);
    await client.verify({ id });
  }
  const { strategies } = await scout.recall({ goal, limit: 1 });
  expect(strategies).toHaveLength(1);
  expect(strategies[0]?.title).toBe(other.title);
  const run = await scout.start({ ...input, strategy: other });
  output(run.id, {});
  await scout.verify({ id: run.id });
  const updated = (await scout.recall({ goal })).strategies;
  expect(updated[0]?.title).toBe(strategy.title);
  expect(updated[1]?.failed).toBe(1);
});

test("durable restarts preserve history but changes to a goal invalidate recommendations", async () => {
  const file = join(root, "workspace.json");
  init(file);
  expect(() => init(file)).toThrow();
  const disk = openLocal(file);
  const agent = disk.agent("Atlas");
  const { id } = await agent.start(input);
  output(id);
  await agent.verify({ id });
  const open = await agent.start({ ...input, requestId: "pending" });
  disk.close();
  const reopen = openLocal(file);
  expect((await reopen.agent("Scout").recall({ goal })).strategies).toHaveLength(1);
  reopen.close();
  const updated = structuredClone(example);
  updated.goals[0]!.check = {
    kind: "file-sha256",
    path: "artifacts/{runId}.json",
    sha256: "a".repeat(64),
  };
  writeFileSync(file, JSON.stringify(updated));
  const changed = openLocal(file);
  const newApi = changed.agent("Atlas");
  expect((await newApi.recall({ goal })).strategies).toHaveLength(0);
  expect((await newApi.snapshot({})).runs).toHaveLength(0);
  await expect(newApi.verify({ id: open.id })).rejects.toMatchObject({ code: "goal_changed" });
  await expect(newApi.reuse({ proofId: id, requestId: "stale" })).rejects.toMatchObject({
    code: "goal_changed",
  });
  expect((await newApi.inspect({ id })).status).toBe("passed");
  changed.close();
  writeFileSync(file, JSON.stringify({ ...example, workspace: "Other" }));
  expect(() => openLocal(file)).toThrow("separate database");
});

test("the agent cannot supply evidence, checks, hidden instructions or arbitrary paths to verify", async () => {
  const { id } = await atlas.start(input);
  for (const fields of [
    { status: "passed" },
    { secret_token: "never" },
    { url: "https://example.test" },
    { path: "/tmp" },
  ]) {
    await expect(atlas.verify({ id, ...fields })).rejects.toMatchObject({ code: "invalid_input" });
  }
  await expect(
    atlas.start({ ...input, strategy: { ...strategy, steps: ["a\u0000b"] } }),
  ).rejects.toThrow();
  await expect(atlas.recall({ goal: "missing" })).rejects.toMatchObject({ status: 404 });
  expect(JSON.stringify(await scout.goals({}))).not.toContain("assertions");
});

test("the bundled walkthrough transfers one strategy across two identities", async () => {
  const result = await demo();
  expect(result.attempts[1]?.recalledFrom).toEqual(result.attempts[0]?.id);
  expect(result.learned.strategies[0]?.passed).toBe(2);
});

test("reuse copies a scoped plan, links the evidence and requires a fresh verification", async () => {
  const original = await atlas.start({ ...input, context: "v2" });
  const request = { proofId: original.id, requestId: "a-new-batch" };
  await expect(scout.reuse(request)).rejects.toMatchObject({ code: "unverified_source" });
  output(original.id);
  await atlas.verify({ id: original.id });
  const next = await scout.reuse(request);
  expect(next).toMatchObject({
    source: { id: original.id, agent: "Atlas" },
    agent: "Scout",
    context: "v2",
    strategyId: original.strategyId,
    strategy,
    status: "running",
    evidence: null,
  });
  expect(await scout.reuse(request)).toEqual(next);
  expect((await scout.verify({ id: next.id })).evidence?.status).toBe("unavailable");
  expect((await atlas.recall({ goal, context: "v2" })).strategies[0]?.passed).toBe(1);
  await expect(
    scout.start({ ...input, context: "v2", requestId: request.requestId }),
  ).rejects.toMatchObject({ code: "request_conflict" });
  output(next.id, { customers: [] });
  const failed = await scout.verify({ id: next.id });
  expect(failed.status).toBe("failed");
  await expect(scout.reuse({ proofId: next.id, requestId: "bad-source" })).rejects.toMatchObject({
    code: "unverified_source",
  });
  expect((await scout.inspect({ id: original.id })).status).toBe("passed");
  expect((await atlas.recall({ goal, context: "v2" })).strategies[0]).toMatchObject({
    passed: 1,
    failed: 1,
    agents: ["Atlas"],
  });
});

test("workspaces from before source links upgrade without losing evidence", async () => {
  const path = join(root, "previous.sqlite");
  const prior = new Memory(example, { path, root });
  const agent = prior.agent("Hazel");
  const { id } = await agent.start(input);
  output(id);
  await agent.verify({ id });
  prior.close();
  const { Database } = await import("bun:sqlite");
  const old = new Database(path);
  old.exec("ALTER TABLE attempts DROP COLUMN sourceId");
  old.close();
  const current = new Memory(example, { path, root });
  const reused = await current.agent("Atlas").reuse({ proofId: id, requestId: "new" });
  expect(reused.source).toEqual({ id, agent: "Hazel" });
  current.close();
  const reopened = new Memory(example, { path, root });
  expect((await reopened.agent("Scout").inspect({ id: reused.id })).source).toEqual(reused.source);
  reopened.close();
});
