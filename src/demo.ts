import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { example } from "./config";
import { Memory } from "./memory";
import type { StrategyInput } from "./types";

export const exportStrategy: StrategyInput = {
  title: "Deduplicate customers by normalized email",
  steps: [
    "Trim whitespace and lowercase each address.",
    "Keep one record per normalized address.",
    "Sort by email and write the customers array.",
  ],
};

// Two independent callers, one real transformation, no model or credentials required.
export async function demo() {
  const root = mkdtempSync(join(tmpdir(), "writ-demo-"));
  const memory = new Memory(example, { root, demo: true });
  try {
    mkdirSync(join(root, "artifacts"));
    const input = [" Lin@example.org ", "ada@example.org", "ADA@EXAMPLE.ORG"];
    const attempts = [];
    for (const name of ["Hazel", "Atlas"]) {
      const agent = memory.agent(name);
      const { strategies } = await agent.recall({ goal: "export" });
      const best = strategies[0];
      const requestId = "customer-export";
      const run = best
        ? await agent.reuse({ proofId: best.proofId, requestId })
        : await agent.start({ goal: "export", strategy: exportStrategy, requestId });
      const customers = [...new Set(input.map((value) => value.trim().toLowerCase()))]
        .sort()
        .map((email) => ({ email }));
      await Bun.write(join(root, "artifacts", `${run.id}.json`), JSON.stringify({ customers }));
      const result = await agent.verify({ id: run.id });
      if (result.status !== "passed") throw new Error(result.evidence?.summary);
      attempts.push({
        agent: name,
        recalledFrom: result.source?.id ?? null,
        id: run.id,
        evidence: result.evidence,
      });
    }
    const learned = await memory.agent("Scout").recall({ goal: "export" });
    if (learned.strategies[0]?.agents.length !== 2)
      throw new Error("Expected two verifying agents.");
    return { attempts, learned };
  } finally {
    memory.close();
    rmSync(root, { recursive: true, force: true });
  }
}
