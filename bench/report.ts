export type Arm = "control" | "writ";
export interface Attempt {
  input: number;
  output: number;
  model: string;
  failure: string | null;
  fingerprint: string;
  answerHash: string;
}
export interface Trial {
  attempts: Attempt[];
  ms: number;
}
export interface Pair {
  id: string;
  title: string;
  first: Arm;
  hint: boolean;
  teacher: Trial;
  control: Trial;
  writ: Trial;
}
export interface Report {
  protocol: string;
  seed: number;
  started: string;
  finished: string;
  corpus: string;
  mode: "live" | "reference";
  versions: Record<string, string>;
  pairs: Pair[];
}

export function result(t: Trial) {
  const last = t.attempts.at(-1);
  if (!last) throw new Error("No attempts in trial");
  const input = t.attempts.reduce((n, a) => n + a.input, 0);
  const output = t.attempts.reduce((n, a) => n + a.output, 0);
  return {
    input,
    output,
    tokens: input + output,
    ms: t.ms,
    passed: last.failure === null,
    first: t.attempts[0]?.failure === null,
    repeated:
      t.attempts.length > 1 &&
      last.failure !== null &&
      last.fingerprint === t.attempts[0]?.fingerprint,
  };
}

function totals(trials: Trial[]) {
  const rows = trials.map(result);
  return {
    first: rows.filter((r) => r.first).length,
    passed: rows.filter((r) => r.passed).length,
    retries: trials.filter((t) => t.attempts.length > 1).length,
    repeated: rows.filter((r) => r.repeated).length,
    input: rows.reduce((n, r) => n + r.input, 0),
    output: rows.reduce((n, r) => n + r.output, 0),
    tokens: rows.reduce((n, r) => n + r.tokens, 0),
    ms: rows.reduce((n, r) => n + r.ms, 0),
  };
}

export function saving(base: number, candidate: number) {
  return base > 0 ? Math.round((1000 * (base - candidate)) / base) / 10 : null;
}

export function summarize(pairs: Pair[]) {
  const control = totals(pairs.map((p) => p.control));
  const writ = totals(pairs.map((p) => p.writ));
  const teacher = totals(pairs.map((p) => p.teacher));
  const wins = pairs.filter((p) => result(p.writ).passed && !result(p.control).passed).length;
  const losses = pairs.filter((p) => !result(p.writ).passed && result(p.control).passed).length;
  return {
    control,
    writ,
    teacher,
    wins,
    losses,
    size: pairs.length,
    hints: pairs.filter((p) => p.hint).length,
    tokenSaving: saving(control.tokens, writ.tokens),
    timeSaving: saving(control.ms, writ.ms),
    targets:
      control.tokens > 0 &&
      writ.tokens <= control.tokens * 0.7 &&
      writ.ms <= control.ms * 0.8 &&
      writ.passed >= control.passed,
  };
}

export function markdown(report: Report) {
  const s = summarize(report.pairs);
  const row = (label: string, t: typeof s.writ) =>
    `| ${label} | ${t.first}/${s.size} | ${t.passed}/${s.size} | ${t.input} | ${t.output} | ${t.tokens} | ${(t.ms / 1000).toFixed(2)} | ${t.retries} | ${t.repeated} |`;
  const cell = (trial: Trial) => {
    const r = result(trial);
    return `${r.passed ? "Pass" : "Fail"} · ${r.tokens} · ${(r.ms / 1000).toFixed(2)}s`;
  };
  return [
    "# Writ Bench",
    "",
    report.mode === "live"
      ? `Paired SQLite tasks · ${report.pairs[0]?.control.attempts[0]?.model} · ${report.started} · seed ${report.seed}`
      : "Offline harness check with reference SQL. No model inference.",
    "",
    "| Condition | First pass | Final pass | Input | Output | Tokens | Seconds | Retries | Repeated errors |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    row("Without Writ", s.control),
    row("With Writ", s.writ),
    row("Teacher, separate setup", s.teacher),
    "",
    `${s.hints} of ${s.size} pairs had a verified strategy. Writ gained ${s.wins} final passes and lost ${s.losses}.`,
    ...(report.mode === "live"
      ? [
          `Token savings ${s.tokenSaving}%. Elapsed time savings ${s.timeSaving}%. Negative values indicate an increase. Combined targets ${s.targets ? "met" : "missed"}.`,
        ]
      : []),
    "",
    "## Per task",
    "",
    "Cells give final outcome, total tokens and wall time. Each arm gets one retry on failure.",
    "",
    "| Task | First arm | Hint | Without Writ | With Writ |",
    "|---|---|---|---|---|",
    ...report.pairs.map(
      (p) =>
        `| ${p.title} | ${p.first} | ${p.hint ? "Yes" : "No"} | ${cell(p.control)} | ${cell(p.writ)} |`,
    ),
    "",
    "Inputs include cache reads and writes. Elapsed time includes startup, grading, retries and Writ operations where used. A repeated error means both attempts failed with the same grader fingerprint. One pair per task is exploratory. Provider latency and caching can affect results.",
    "",
  ].join("\n");
}
