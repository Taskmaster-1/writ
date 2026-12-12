// Human-facing routes share Studio's entry document and work on a fresh GET.
export const pages = {
  overview: "Overview",
  library: "Strategy library",
  runs: "Run history",
  agents: "Agents",
  checks: "Outcome checks",
  bench: "Writ Bench",
  connect: "Connect agent",
};
export type Page = keyof typeof pages;
export function pathFor(page: Page) {
  return page === "overview" ? "/" : `/${page}`;
}
export function pageAt(path: string): Page | undefined {
  if (path === "/") return "overview";
  const key = path.replace(/^\//, "").replace(/\/$/, "");
  if (Object.hasOwn(pages, key)) return key as Page;
}
