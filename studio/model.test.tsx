import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Run, Snapshot, Strategy } from "../src/types";
import { Checks, Library, Runs } from "./browse";
import { Overview } from "./flow";
import { link, matches, overview, rank, route } from "./model";

const strategy: Strategy = {
  id: "normalize",
  goal: "export",
  context: "default",
  title: "Sort contact rows",
  steps: ["Sort by last name."],
  passed: 2,
  failed: 1,
  agents: ["Hazel"],
  proofId: "pass",
  score: 0.2,
  lastUsed: "2026-01-01T11:00:00Z",
};

function run(id: string, status: Run["status"], hour: number): Run {
  const time = `2026-01-01T${hour}:00:00Z`;
  return {
    id,
    status,
    agent: "Hazel",
    goal: strategy.goal,
    context: "default",
    source: null,
    strategyId: strategy.id,
    strategy,
    createdAt: time,
    finishedAt: status === "running" ? null : time,
    evidence: status === "passed" ? { status, summary: "Passed", digest: "f".repeat(64) } : null,
    lesson: status === "failed" ? "Use a stable sort." : null,
  };
}

const data: Snapshot = {
  workspace: "Test library",
  demo: false,
  goals: [
    {
      id: "export",
      kind: "file-json",
      title: "Process contacts",
      description: "Produce rows.",
      revision: "1",
    },
  ],
  strategies: [strategy],
  runs: [
    run("open", "running", 14),
    run("fail", "failed", 13),
    run("pass", "passed", 12),
    run("other", "passed", 10),
  ],
};

test("library counts finished outcomes and links just the latest pass of each check", () => {
  const result = overview(data);
  expect(result.agents).toEqual(["Hazel"]);
  expect(result.rate).toBe("67%");
  expect(result.passes.map((r) => r.id)).toEqual(["pass"]);
  expect(overview({ ...data, runs: [run("open", "running", 10)] }).rate).toBe("—");
  const html = renderToStaticMarkup(<Overview data={data} active={false} onAgent={() => {}} />);
  expect(html).toContain("#library/run/pass");
  expect(html).not.toContain("#library/run/other");
});

test("search can match across fields and sort modes respect evidence, time and frequency", () => {
  expect(matches("email  HAZEL", "Hazel", "Normalize eMail")).toBe(true);
  expect(matches("Hazel email", "Hazel", "Split name")).toBe(false);
  const newer = { ...strategy, score: 0.1, passed: 4, lastUsed: "2026-01-05T00:00:00Z" };
  expect([newer, strategy].sort(rank("top"))[0]).toBe(strategy);
  expect([strategy, newer].sort(rank("recent"))[0]).toBe(newer);
  expect([strategy, newer].sort(rank("runs"))[0]).toBe(newer);
});

test("deep links preserve their originating view and reject malformed IDs", () => {
  expect(route(link("checks", "run", "a/b"))).toEqual({ page: "checks", panel: "run", id: "a/b" });
  expect(route("#runs/goal/%")).toEqual({ page: "runs" });
  expect(route("#other")).toEqual({ page: "library" });
});

test("library, checks and run history render escaped agent content and deep links", () => {
  const unsafe = { ...strategy, title: "<script>alert('x')</script>" };
  const library = renderToStaticMarkup(<Library data={{ ...data, strategies: [unsafe] }} />);
  expect(library).toContain("&lt;script&gt;");
  expect(library).not.toContain("<script>");
  expect(library).toContain("#library/strategy/normalize");
  expect(renderToStaticMarkup(<Checks data={data} />)).toContain("#checks/goal/export");
  const runs = renderToStaticMarkup(<Runs data={data} agent="Hazel" clearAgent={() => {}} />);
  expect(runs).toContain("#runs/run/fail");
  expect(runs).toContain("#runs/run/open");
  expect(renderToStaticMarkup(<Library data={{ ...data, runs: [], strategies: [] }} />)).toContain(
    "Waiting for the first verified run",
  );
});
