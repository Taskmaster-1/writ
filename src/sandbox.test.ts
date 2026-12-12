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
