import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import pilot from "../bench/results/pilot.json";
import { Bench, readReport } from "./bench";

test("the published pilot renders measured costs and the timing caveat", () => {
  const html = renderToStaticMarkup(<Bench />);
  for (const value of ["32,498", "31,041", "+4.7%", "−3.7%", "304,354", "98.5%", "4 of 20 tasks"]) {
    expect(html).toContain(value);
  }
  for (const p of pilot.pairs) expect(html).toContain(p.title);
});
test("local report import excludes reference answers, invalid metrics and incomplete comparisons", () => {
  const p = pilot.pairs[0]!;
  const attempt = p.control.attempts[0]!;
  const trial = (patch: Record<string, unknown>) => ({
    ...p,
    control: { ...p.control, attempts: [{ ...attempt, ...patch }] },
  });
  for (const patch of [
    { mode: "reference" },
    { finished: "" },
    { pairs: [] },
    { pairs: [p, p] },
    { pairs: [trial({ input: -1 })] },
    { pairs: [trial({ model: "different-worker" })] },
    { pairs: [trial({ fingerprint: null })] },
  ])
    expect(() => readReport({ ...pilot, ...patch })).toThrow();
  expect(readReport({ ...pilot, pairs: [p] }).pairs).toHaveLength(1);
});
