import type { Run, Snapshot, Strategy } from "../src/types";

export const pages = {
  library: "Experience library",
  runs: "Run history",
  checks: "Outcome checks",
};
export type Page = keyof typeof pages;
export type Panel = "run" | "strategy" | "goal" | "connect";

export function route(hash: string): { page: Page; panel?: Panel; id?: string } {
  const [section, panel, id] = hash.slice(1).split("/");
  const page = section === "runs" || section === "checks" ? section : "library";
  if (panel === "connect") return { page, panel };
  if (id && (panel === "run" || panel === "strategy" || panel === "goal")) {
    try {
      return { page, panel, id: decodeURIComponent(id) };
    } catch {
      return { page };
    }
  }
  return { page };
}

export function link(page: Page, panel: Panel, id?: string) {
  return `#${page}/${panel}${id ? `/${encodeURIComponent(id)}` : ""}`;
}

export function ago(iso: string) {
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 86400 * 7) return `${Math.floor(seconds / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function timestamp(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}

export function percent(passed: number, total: number) {
  return total ? `${Math.round((100 * passed) / total)}%` : "—";
}

export function matches(query: string, ...fields: string[]) {
  const content = fields.join(" ").toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => content.includes(word));
}

export function rank(method: string) {
  return (a: Strategy, b: Strategy) => {
    if (method === "recent") return Date.parse(b.lastUsed) - Date.parse(a.lastUsed);
    if (method === "runs") return b.passed + b.failed - a.passed - a.failed;
    return b.score - a.score;
  };
}

function mostRecentPasses(runs: Run[]) {
  const seen = new Set<string>();
  return runs
    .filter((run) => run.status === "passed")
    .sort(
      (a, b) => Date.parse(b.finishedAt ?? b.createdAt) - Date.parse(a.finishedAt ?? a.createdAt),
    )
    .filter((run) => {
      if (seen.has(run.goal)) return false;
      seen.add(run.goal);
      return true;
    })
    .slice(0, 3);
}

export function overview(data: Snapshot) {
  const agents = [...new Set(data.runs.map((run) => run.agent))];
  const finished = data.runs.filter((run) => run.status !== "running");
  return {
    agents,
    passes: mostRecentPasses(finished),
    rate: percent(finished.filter((r) => r.status === "passed").length, finished.length),
  };
}

export const mechanisms: Record<string, string> = {
  "file-json": "JSON file",
  "https-json": "HTTPS response",
  "file-sha256": "SHA-256 file hash",
};
