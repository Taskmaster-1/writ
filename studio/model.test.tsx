import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Page, pageAt, pages, pathFor } from "../src/pages";
import type { Run, Snapshot, Strategy } from "../src/types";
import { Checks, Library, Runs } from "./browse";
import { Agents, actors, Overview, timeline } from "./flow";
import { link, matches, overview, rank, route } from "./model";
import { Navigation } from "./navigation";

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

test("overview counts finished outcomes and identifies each check’s latest pass", () => {
  const result = overview(data);
  expect(result.agents).toEqual(["Hazel"]);
  expect(result.rate).toBe("67%");
  expect(result.passes.map((r) => r.id)).toEqual(["pass"]);
  expect(overview({ ...data, runs: [run("open", "running", 10)] }).rate).toBe("—");
  const html = renderToStaticMarkup(<Overview data={data} active={false} />);
  expect(html).toContain("#overview/run/pass");
  expect(html).toContain("Collective memory");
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

test("every Studio destination has a fresh URL and supports scoped deep links", () => {
  const nav = renderToStaticMarkup(<Navigation page="agents" data={data} offline={false} />);
  for (const page of Object.keys(pages) as Page[]) {
    expect(pageAt(pathFor(page))).toBe(page);
    expect(pageAt(`/${page}/`)).toBe(page);
    expect(nav).toContain(`href="${pathFor(page)}"`);
    expect(route(link(page, "run", "a/b #1"))).toEqual({ page, panel: "run", id: "a/b #1" });
  }
  expect(pageAt("/")).toBe("overview");
  expect(pageAt("/agents/other")).toBeUndefined();
  expect(pageAt("/constructor")).toBeUndefined();
});

test("activity groups by local start time with exclusive upper boundaries", () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute);
  const runs = [at(7, 12), at(7, 11, 59), at(1, 0), at(0, 23, 59)].map((time, i) => ({
    ...data.runs[i]!,
    createdAt: time.toISOString(),
  }));
  const now = at(7, 12, 30).getTime();
  const hours = timeline(runs, 24, now);
  expect(hours).toHaveLength(24);
  expect(hours.at(-1)).toMatchObject({ running: 1, total: 1 });
  expect(hours.at(-2)).toMatchObject({ failed: 1, total: 1 });
  const days = timeline(runs, 168, now);
  expect(days.map((day) => day.total)).toEqual([1, 0, 0, 0, 0, 0, 2]);
  expect(days[0]?.passed).toBe(1);
});

test("agents count cross-agent reuse, exclude open runs from rates and link to filtered history", () => {
  const source = { id: "pass", agent: "Hazel" };
  const learner = { ...run("retry", "running", 16), agent: "Scout & Co", source };
  const own = { ...run("self", "running", 15), source };
  const snapshot = { ...data, runs: [learner, own, ...data.runs] };
  const [first, second] = actors(snapshot);
  expect(first).toMatchObject({ name: "Hazel", rate: "67%", reused: 0, wins: 2 });
  expect(second).toMatchObject({ name: learner.agent, rate: "—", reused: 1, strategies: [] });
  const html = renderToStaticMarkup(<Agents data={snapshot} />);
  expect(html).toContain("/runs?agent=Scout%20%26%20Co");
  expect(html).toContain("#agents/strategy/normalize");
  expect(html).toContain("#agents/run/retry");
  const history = renderToStaticMarkup(
    <Runs data={snapshot} agent={learner.agent} clearAgent={() => {}} />,
  );
  expect(history).toContain("#runs/run/retry");
  expect(history).not.toContain("#runs/run/self");
});
