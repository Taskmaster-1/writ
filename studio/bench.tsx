import { ArrowDownToLine, ChartNoAxesCombined, ChevronDown, FileUp, ScanLine } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";
import { type Report, result, saving, summarize } from "../bench/report";
import raw from "../bench/results/pilot.json";
import "./bench.css";

const integer = z.number().int().nonnegative();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const trial = z.object({
  ms: integer,
  attempts: z
    .array(
      z.object({
        input: integer,
        output: integer,
        model: z.string().min(1).max(128),
        failure: z.string().max(128).nullable(),
        fingerprint: digest,
        answerHash: digest,
      }),
    )
    .min(1)
    .max(2),
});
const schema = z.object({
  mode: z.literal("live"),
  protocol: z.literal("writ-bench-sql-v1"),
  started: z.iso.datetime(),
  finished: z.iso.datetime(),
  seed: integer,
  corpus: digest,
  versions: z.record(z.string(), z.string()),
  pairs: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        title: z.string().min(1).max(150),
        first: z.enum(["writ", "control"]),
        hint: z.boolean(),
        teacher: trial,
        control: trial,
        writ: trial,
      }),
    )
    .min(1)
    .max(20),
});

export function readReport(data: unknown): Report {
  const r = schema.parse(data);
  const worker = r.pairs[0]!.control.attempts[0]!.model;
  if (Date.parse(r.finished) < Date.parse(r.started)) throw new Error("Invalid report dates.");
  if (
    new Set(r.pairs.map((p) => p.id)).size !== r.pairs.length ||
    r.pairs.some((p) => [...p.writ.attempts, ...p.control.attempts].some((a) => a.model !== worker))
  ) {
    throw new Error("Expected unique task IDs and one worker model.");
  }
  return r;
}
const pilot = readReport(raw);
const format = (n: number) => n.toLocaleString("en-US");
const seconds = (n: number) => `${(n / 1000).toFixed(2)}s`;
function delta(a: number, b: number) {
  const d = saving(a, b);
  if (d === null) return "—";
  return `${(d < 0 ? "+" : d > 0 ? "−" : "") + Math.abs(d)}%`;
}

function Comparison({ report }: { report: Report }) {
  const [metric, setMetric] = useState<"tokens" | "ms">("tokens");
  const fmt = metric === "tokens" ? format : seconds;
  const rows = report.pairs.map((p) => ({
    ...p,
    control: result(p.control),
    writ: result(p.writ),
  }));
  const max = Math.max(1, ...rows.flatMap((r) => [r.control[metric], r.writ[metric]]));
  const lower = rows.filter((r) => r.control[metric] > r.writ[metric]).length;
  return (
    <section className="surface comparisons">
      <div className="section-head">
        <h2>Task comparison</h2>
        <div className="ranges">
          <button
            type="button"
            aria-pressed={metric === "tokens"}
            onClick={() => setMetric("tokens")}
          >
            Tokens
          </button>
          <button type="button" aria-pressed={metric === "ms"} onClick={() => setMetric("ms")}>
            Time
          </button>
        </div>
      </div>
      <p aria-live="polite">
        With Writ, the worker {metric === "tokens" ? "used fewer tokens" : "was faster"} on {lower}{" "}
        of {rows.length} tasks.
      </p>
      <div className="pair-grid pair-labels">
        <span>SQLite task</span>
        <span aria-hidden="true" className="bar-gap" />
        <span>
          <i />
          Without Writ
        </span>
        <span>
          <i />
          With Writ
        </span>
        <span>Change</span>
      </div>
      {rows.map(({ title, id, control, writ, first, hint }) => (
        <details key={id}>
          <summary className="pair-grid">
            <strong>
              <ChevronDown size={14} />
              {title}
            </strong>
            <span className="dual-bars" aria-hidden="true">
              <i style={{ width: `${(control[metric] / max) * 100}%` }} />
              <i style={{ width: `${(writ[metric] / max) * 100}%` }} />
            </span>
            <span>{fmt(control[metric])}</span>
            <span>{fmt(writ[metric])}</span>
            <span
              className={
                writ[metric] < control[metric]
                  ? "positive"
                  : writ[metric] > control[metric]
                    ? "negative"
                    : ""
              }
            >
              {delta(control[metric], writ[metric])}
            </span>
          </summary>
          <div className="pair-detail">
            <p>
              First condition {first === "writ" ? "with Writ" : "without Writ"} ·{" "}
              {hint ? "Strategy retrieved" : "No strategy available"}
            </p>
            {[control, writ].map((r, i) => (
              <p key={i === 0 ? "control" : "writ"}>
                <b>{i === 0 ? "Without Writ" : "With Writ"}</b> · {r.passed ? "Passed" : "Failed"}{" "}
                {r.first ? "on first try" : "after retry"} · {format(r.input)} in ·{" "}
                {format(r.output)} out · {seconds(r.ms)}
              </p>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}

export function Bench() {
  const [report, setReport] = useState(pilot);
  const [error, setError] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const { control: c, writ: w, teacher, size, targets, hints } = summarize(report.pairs);
  const model = report.pairs[0]!.control.attempts[0]!.model;
  const stats = [
    ["First pass", `${c.first}/${size}`, `${w.first}/${size}`],
    ["Final pass", `${c.passed}/${size}`, `${w.passed}/${size}`],
    ["Input tokens", format(c.input), format(w.input)],
    ["Output tokens", format(c.output), format(w.output)],
    ["Total tokens", format(c.tokens), format(w.tokens)],
    ["Elapsed time", seconds(c.ms), seconds(w.ms)],
    ["Retries", c.retries, w.retries],
    ["Repeated errors", c.repeated, w.repeated],
  ] as const;
  return (
    <div className="bench">
      <div className="report-toolbar">
        <div className="eyebrow">
          <ScanLine size={16} /> {report === pilot ? "Published pilot" : "Local report"} ·{" "}
          {report.started.slice(0, 10)}
        </div>
        <input
          type="file"
          ref={file}
          hidden
          accept="application/json,.json"
          aria-label="Report JSON"
          onChange={async (event) => {
            const selected = event.target.files?.[0];
            event.target.value = "";
            if (!selected) return;
            try {
              if (selected.size > 1024 * 1024) throw new Error();
              setReport(readReport(JSON.parse(await selected.text())));
              setError(false);
            } catch {
              setError(true);
            }
          }}
        />
        {report !== pilot && (
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              setReport(pilot);
              setError(false);
            }}
          >
            Reset to pilot
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => file.current?.click()}
          title="Open a completed live report.json in this tab"
        >
          <FileUp size={14} />
          Open report
        </button>
        <a
          download="writ-bench.json"
          className="btn"
          href={
            "data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify(report, null, 2))
          }
        >
          <ArrowDownToLine size={15} />
          JSON
        </a>
      </div>
      {error && (
        <p className="error-banner" role="alert">
          Choose a completed Writ Bench live report.json under 1 MB with one worker model.
        </p>
      )}
      <div className="bench-top">
        <section className="surface results">
          <h2>Worker totals</h2>
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Without Writ</th>
                <th>With Writ</th>
              </tr>
            </thead>
            <tbody>
              {stats.map(([label, a, b]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{a}</td>
                  <td>{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="surface findings">
          <div className="eyebrow">
            <ChartNoAxesCombined size={16} /> {size} paired tasks
          </div>
          <h2>{targets ? "Both targets reached" : "Targets missed"}</h2>
          <div className="changes">
            {(
              [
                ["Tokens", c.tokens, w.tokens, 30],
                ["Time", c.ms, w.ms, 20],
              ] as const
            ).map(([label, a, b, target]) => (
              <div key={label}>
                <span>{label}</span>
                <strong className={b > a ? "negative" : "positive"}>{delta(a, b)}</strong>
                <small>Goal −{target}%</small>
              </div>
            ))}
          </div>
          <p>
            {report === pilot
              ? "The session boundaries task accounted for 98.5% of the time saved. Both conditions passed on the first try, so this pilot cannot tell us if Writ reduces retries."
              : "The target requires 30% fewer tokens and 20% less time with no drop in final accuracy. Each task has just one paired observation."}
          </p>
          <details>
            <summary>Method and setup costs</summary>
            <p>
              Codex solved a related problem first. Claude Code ({model}) then solved the new task
              twice in separate sessions. Writ supplied tips on {hints} of {size} tasks. Seed{" "}
              {report.seed}.
            </p>
            <p>
              Teacher setup took {seconds(teacher.ms)} and {format(teacher.tokens)} tokens, counted
              separately. Worker time includes CLI startup, grading and memory operations. Inputs
              include cached tokens.
            </p>
            <p>
              Open a finished live report from your computer to replace this view. Files stay in
              this tab.
            </p>
          </details>
        </section>
      </div>
      <Comparison report={report} />
    </div>
  );
}
