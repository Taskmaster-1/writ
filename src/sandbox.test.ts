import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { createApp } from "./app";
import { createSandbox } from "./sandbox";
import type { Snapshot } from "./types";

test("the temporary Studio walkthrough reuses a known plan and verifies fresh files", async () => {
  const demo = await createSandbox();
  try {
    const app = createApp(demo.memory, 8787, { demo: demo.replay });
    const url = "http://127.0.0.1:8787/api/";
    const initial: Snapshot = (await (await app(new Request(`${url}snapshot`))).json()) as Snapshot;
    expect(initial.demo).toBe(true);
    expect(initial.goals).toHaveLength(5);
    expect(initial.strategies).toHaveLength(7);
    expect(initial.runs.some((r) => r.lesson)).toBe(true);
    expect(initial.runs.some((r) => r.evidence?.status === "failed")).toBe(true);
    const ids = new Set<string>();
    for (const g of initial.goals) {
      const res = await app(
        new Request(`${url}demo`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        }),
      );
      const snapshot: Snapshot = (await res.json()) as Snapshot;
      const latest = snapshot.runs[0]!;
      expect(latest.goal).toBe(g.id);
      expect(latest.source?.id).toBe(initial.strategies.find((s) => s.goal === g.id)?.proofId);
      expect(latest.source?.agent).not.toBe(latest.agent);
      expect(latest.evidence?.digest).toMatch(/^[a-f0-9]{64}$/);
      expect(latest.status).toBe("passed");
      expect(initial.strategies.find((s) => s.goal === g.id)?.id).toBe(latest.strategyId);
      ids.add(latest.id);
      expect(snapshot.runs.length).toBe(initial.runs.length + ids.size);
    }
  } finally {
    demo.close();
  }
  expect(existsSync(demo.root)).toBe(false);
});

test("seeded agents reuse earlier verified runs across a week of activity", async () => {
  const demo = await createSandbox();
  try {
    const { runs } = await demo.memory.agent("Guest").snapshot({});
    expect(runs).toHaveLength(47);
    expect(runs.filter((r) => r.status === "passed")).toHaveLength(38);
    const days = new Map<string, number>();
    const learners = new Set<string>();
    const byId = new Map(runs.map((r) => [r.id, r]));
    for (const run of runs) {
      const day = new Date(run.createdAt).toDateString();
      days.set(day, (days.get(day) ?? 0) + 1);
      if (!run.source) continue;
      learners.add(run.agent);
      const proof = byId.get(run.source.id);
      expect(proof).toMatchObject({
        agent: run.source.agent,
        status: "passed",
        strategyId: run.strategyId,
      });
      expect(run.agent).not.toBe(run.source.agent);
      expect(Date.parse(proof!.finishedAt!)).toBeLessThan(Date.parse(run.createdAt));
    }
    expect(learners.size).toBe(4);
    expect(days.size).toBe(7);
    expect(Math.max(...days.values())).toBeLessThanOrEqual(9);
  } finally {
    demo.close();
  }
});
