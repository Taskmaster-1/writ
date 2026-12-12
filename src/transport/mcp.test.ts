import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Memory } from "../memory";
import { createApi, remoteApi } from "./index";
import { createMcp } from "./mcp";

test("an MCP agent's checked work informs a second HTTP agent", async () => {
  const root = mkdtempSync(join(tmpdir(), "writ-agent-"));
  const memory = new Memory(
    {
      workspace: "test",
      goals: [
        {
          id: "report",
          title: "Report",
          description: "Produce a report",
          check: {
            kind: "file-json",
            path: "private-{runId}.json",
            assertions: [{ path: "valid", equals: true }],
          },
        },
      ],
    },
    { root },
  );
  const handler = createApi({
    authenticate: (token) => {
      if (token === "worker-a") return { api: memory.agent("alice"), readOnly: false };
      if (token === "worker-b") return { api: memory.agent("bob"), readOnly: false };
      return null;
    },
  });
  const origin = "http://localhost:8790";
  const alice = createMcp(remoteApi(origin, "worker-a", handler));
  const bob = remoteApi(origin, "worker-b", handler);
  const [up, down] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  try {
    await alice.connect(up);
    await client.connect(down);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "writ_fail",
      "writ_goals",
      "writ_inspect",
      "writ_recall",
      "writ_reuse",
      "writ_start",
      "writ_verify",
    ]);
    expect(tools.find((t) => t.name === "writ_inspect")?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "writ_start")?.inputSchema.required).toContain("requestId");
    const goals = await client.callTool({ name: "writ_goals" });
    expect(goals.structuredContent).toEqual({ goals: await bob.goals({}) });
    expect(JSON.stringify(goals)).not.toContain("private-");
    const plan = {
      goal: "report",
      strategy: { title: "Summarize", steps: ["Select valid rows", "Export the report"] },
      requestId: "run-1",
    };
    const start = await client.callTool({ name: "writ_start", arguments: plan });
    expect(start.structuredContent).toMatchObject({ agent: "alice", status: "running" });
    const id = String((start.structuredContent as { id: string }).id);
    await expect(bob.verify({ id })).rejects.toMatchObject({ code: "wrong_agent" });
    const spoof = await client.callTool({ name: "writ_verify", arguments: { id, passed: true } });
    expect(spoof.isError).toBe(true);
    expect((await bob.recall({ goal: "report" })).strategies).toEqual([]);
    await Bun.write(
      join(root, `private-${id}.json`),
      JSON.stringify({ valid: true, ignored: "secret" }),
    );
    const verified = await client.callTool({ name: "writ_verify", arguments: { id } });
    expect(verified.structuredContent).toMatchObject({
      status: "passed",
      evidence: { status: "passed" },
    });
    expect(JSON.stringify(verified)).not.toContain("secret");
    expect((await bob.recall({ goal: "report" })).strategies[0]).toMatchObject({
      ...plan.strategy,
      agents: ["alice"],
      passed: 1,
    });
    const copied = await bob.reuse({ proofId: id, requestId: "from-alice" });
    expect(copied.source).toEqual({ id, agent: "alice" });
    const reused = await client.callTool({
      name: "writ_reuse",
      arguments: { proofId: id, requestId: "repeat" },
    });
    expect(reused.structuredContent).toMatchObject({
      source: { id, agent: "alice" },
      status: "running",
      evidence: null,
    });
    const failed = await bob.start({
      ...plan,
      strategy: { title: "Use cache", steps: ["Load latest cache"] },
    });
    await bob.fail({ id: failed.id, lesson: "The cached report was stale." });
    const recalled = await client.callTool({ name: "writ_recall", arguments: { goal: "report" } });
    expect(recalled.structuredContent).toMatchObject({
      lessons: [{ runId: failed.id, lesson: "The cached report was stale." }],
    });
  } finally {
    await client.close();
    await alice.close();
    memory.close();
    rmSync(root, { recursive: true, force: true });
  }
});
