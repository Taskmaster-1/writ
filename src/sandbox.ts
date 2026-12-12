import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Config, example } from "./config";
import { exportStrategy } from "./demo";
import { Memory } from "./memory";
import type { StrategyInput } from "./types";

const agents = ["Atlas", "Scout", "Cedar", "Hazel"];
const config: Config = {
  workspace: "Demo workspace",
  goals: [
    {
      ...example.goals[0]!,
      description:
        "Keep two unique addresses in the sample export. Emails must be lowercase and sorted.",
    },
    {
      id: "invoices",
      title: "Reconcile invoice totals",
      description: "Return a total of 8,420 cents across three distinct invoice lines.",
      check: {
        kind: "file-json",
        path: "artifacts/{runId}.json",
        assertions: [
          { path: "cents", equals: 8420 },
          { path: "lines", equals: 3 },
        ],
      },
    },
    {
      id: "release",
      title: "Build a release manifest",
      description: "Publish version 2.4.0 with a sorted list of both release assets.",
      check: {
        kind: "file-json",
        path: "artifacts/{runId}.json",
        assertions: [
          { path: "version", equals: "2.4.0" },
          { path: "assets", type: "array" },
          { path: "assets.length", equals: 2 },
          { path: "assets.0", equals: "app.js" },
          { path: "assets.1", equals: "style.css" },
        ],
      },
    },
    {
      id: "restore",
      title: "Restore a file from backup",
      description: "Match the original file digest exactly, including line endings.",
      check: {
        kind: "file-sha256",
        path: "artifacts/{runId}.txt",
        sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      },
    },
    {
      id: "events",
      title: "Order events by timestamp",
      description: "Normalize two time zones and order the events by their UTC instant.",
      check: {
        kind: "file-json",
        path: "artifacts/{runId}.json",
        assertions: [
          { path: "events.0", equals: "2026-01-01T08:00:00.000Z" },
          { path: "events.1", equals: "2026-01-01T08:30:00.000Z" },
        ],
      },
    },
  ],
};

const invoices = [
  { id: 1, cents: 5200 },
  { id: 2, cents: 3010 },
  { id: 3, cents: 210 },
  { id: 2, cents: 3010 },
];
const emails = ["Lin@example.org", "ada@example.org", "ADA@EXAMPLE.ORG "];
const assets = ["style.css", "app.js", "source.map"];
const clean = (v: string) => v.trim().toLowerCase();
const customers = (list: string[]) => ({ customers: list.map((email) => ({ email })) });
const total = (rows: typeof invoices) => ({
  lines: rows.length,
  cents: rows.reduce((n, r) => n + r.cents, 0),
});

interface Fixture extends StrategyInput {
  goal: string;
  produce: () => unknown;
  history: string;
  lesson: string;
}
// Each character is an example producer event. A pass still requires an independent file check.
const fixtures: Fixture[] = [
  {
    goal: "export",
    ...exportStrategy,
    produce: () => customers([...new Set(emails.map(clean))].sort()),
    history: "+++-+++++",
    lesson: "Trim trailing spaces before computing the key.",
  },
  {
    goal: "invoices",
    title: "Sum invoice lines in integer cents",
    steps: [
      "Index the lines by invoice line ID.",
      "Sum the distinct amounts as whole cents.",
      "Write the total and the number of lines.",
    ],
    produce: () => total([...new Map(invoices.map((x) => [x.id, x])).values()]),
    history: "++!+++++",
    lesson: "Deduplicate line IDs before summing a retried import.",
  },
  {
    goal: "release",
    title: "Filter build assets before packaging",
    steps: [
      "Read the release version from the build.",
      "Keep JavaScript and CSS files only.",
      "Sort paths and serialize the manifest.",
    ],
    produce: () => ({
      version: "2.4.0",
      assets: assets.filter((a) => /\.(js|css)$/.test(a)).sort(),
    }),
    history: "+++++++",
    lesson: "Remove source maps before calculating the manifest.",
  },
  {
    goal: "events",
    title: "Convert timestamps to UTC before sorting",
    steps: [
      "Parse each timestamp with its original offset.",
      "Convert dates to a common ISO format.",
      "Order the normalized timestamps.",
    ],
    produce: () => ({
      events: ["2026-01-01T08:30:00Z", "2026-01-01T10:00:00+02:00"]
        .map((t) => new Date(t).toISOString())
        .sort(),
    }),
    history: "-++!+++",
    lesson: "Sorting local dates drops the time zone offset.",
  },
  {
    goal: "restore",
    title: "Restore the original bytes from a snapshot",
    steps: [
      "Select the matching snapshot.",
      "Decode the stored bytes without normalizing text.",
      "Write the file in binary mode.",
    ],
    produce: () => Buffer.from("YWJj", "base64"),
    history: "++-+++",
    lesson: "A trailing newline changes the digest.",
  },
  {
    goal: "export",
    title: "Group adjacent matching email addresses",
    steps: [
      "Lowercase and trim each address.",
      "Sort the entire address list.",
      "Emit the first address in each group.",
    ],
    produce: () =>
      customers(
        emails
          .map(clean)
          .sort()
          .filter((s, i, all) => i === 0 || s !== all[i - 1]),
      ),
    history: "+!-++",
    lesson: "Sort globally before splitting batches.",
  },
  {
    goal: "invoices",
    title: "Reconcile sorted invoice IDs in one pass",
    steps: [
      "Order the records by line ID.",
      "Ignore consecutive duplicate IDs.",
      "Accumulate the remaining amounts.",
    ],
    produce: () =>
      total(
        invoices.toSorted((a, b) => a.id - b.id).filter((r, i, all) => r.id !== all[i - 1]?.id),
      ),
    history: "-++!+",
    lesson: "Check the export is sorted before comparing adjacent IDs.",
  },
];

export async function createSandbox() {
  const root = mkdtempSync(join(tmpdir(), "writ-studio-"));
  let time: number | undefined;
  const memory = new Memory(config, { root, demo: true, now: () => new Date(time ?? Date.now()) });
  const close = () => {
    memory.close();
    rmSync(root, { recursive: true, force: true });
  };
  let next = 0;
  async function produce(fixture: Fixture, actor: string, event: string, proofId?: string) {
    const agent = memory.agent(actor);
    const { title, steps } = fixture;
    const run = proofId
      ? await agent.reuse({ proofId, requestId: crypto.randomUUID() })
      : await agent.start({
          goal: fixture.goal,
          strategy: { title, steps },
          requestId: crypto.randomUUID(),
        });
    if (time !== undefined) time += 2300;
    if (event === "!") return agent.fail({ id: run.id, lesson: fixture.lesson });
    const value = event === "+" ? fixture.produce() : {};
    const ext = fixture.goal === "restore" ? "txt" : "json";
    const path = join(root, "artifacts", `${run.id}.${ext}`);
    await Bun.write(path, Buffer.isBuffer(value) ? value : JSON.stringify(value));
    const result = await agent.verify({ id: run.id });
    if (result.status !== (event === "+" ? "passed" : "failed"))
      throw new Error("Unexpected demo outcome.");
    return result;
  }

  // Reconstruct a clearly labeled, synthetic working week in a fresh workspace.
  try {
    const events = fixtures
      .flatMap((f, i) =>
        Array.from(f.history, (event, j) => ({
          f,
          event,
          i,
          j,
          age: (f.history.length - 1 - j) * 7 + i,
        })),
      )
      .sort((a, b) => b.age - a.age);
    const latest = Date.now() - 62_000;
    const first = new Date(latest);
    first.setDate(first.getDate() - 6);
    first.setHours(9, 0, 0, 0);
    const spacing = (latest - first.getTime()) / (events.length - 1);
    const handoffs = new Map<Fixture, { id: string; agent: string }>();
    for (const [index, { f, event, i, j }] of events.entries()) {
      time = Math.round(first.getTime() + index * spacing);
      // Other agents follow the original proof until a failure prompts a fresh attempt.
      const actor = agents[(i + j) % agents.length]!;
      const proof = handoffs.get(f);
      const run = await produce(f, actor, event, proof?.agent === actor ? undefined : proof?.id);
      if (run.status !== "passed") handoffs.delete(f);
      else if (!run.source) handoffs.set(f, run);
    }
    time = undefined;
  } catch (error) {
    close();
    throw error;
  }

  async function replay() {
    const turn = next++;
    const goal = config.goals[turn % config.goals.length]!.id;
    const actor = agents[(turn + 1) % agents.length]!;
    const agent = memory.agent(actor);
    const best = (await agent.recall({ goal })).strategies[0];
    // Only the known, in-process fixture implementations can run. Never interpret model output.
    const match = fixtures.find(
      (f) =>
        f.goal === goal &&
        f.title === best?.title &&
        JSON.stringify(f.steps) === JSON.stringify(best.steps),
    );
    if (!match || !best) throw new Error("Cannot replay an unknown strategy.");
    const source = await agent.inspect({ id: best.proofId });
    const learner = actor === source.agent ? agents[(turn + 2) % agents.length]! : actor;
    await produce(match, learner, "+", best.proofId);
    return agent.snapshot({});
  }
  return { memory, root, close, replay };
}
