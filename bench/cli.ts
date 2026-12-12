import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { hash } from "../src/config";
import { live } from "./agents";
import { evaluate, reference, schedule } from "./experiment";
import { grade } from "./grade";
import { markdown, type Report, summarize } from "./report";
import { tasks } from "./tasks";

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    live: { type: "boolean" },
    seed: { type: "string", default: "41" },
    limit: { type: "string" },
    out: { type: "string" },
    resume: { type: "boolean" },
    help: { type: "boolean" },
  },
});

if (values.help) {
  console.log(`bun run bench [--live] [--seed 41] [--limit 20] [--out DIR] [--resume]
Default: offline harness check using reference answers. --live calls the signed-in Codex and Claude CLIs.
Allow 3 to 6 model requests per task. Completed pairs can be resumed with the same settings and directory.`);
  process.exit(0);
}

function version(cmd: string) {
  const proc = Bun.spawnSync([cmd, "--version"]);
  if (proc.exitCode !== 0) throw new Error(`${cmd} unavailable`);
  return proc.stdout.toString().trim().split("\n")[0]!;
}

const seed = Number(values.seed);
const limit = Number(values.limit ?? tasks.length);
if (
  !Number.isSafeInteger(seed) ||
  seed < 0 ||
  !Number.isInteger(limit) ||
  limit < 1 ||
  limit > tasks.length
)
  throw new Error("Use a nonnegative integer seed and select 1–20 tasks.");
const mode = values.live ? "live" : "reference";
const out = resolve(values.out ?? join(".writ-bench", mode));
const dest = join(out, "report.json");
const versions = {
  bun: Bun.version,
  python: version("python3"),
  ...(values.live ? { codex: version("codex"), claude: version("claude") } : {}),
};
const plan = schedule(tasks, seed).slice(0, limit);
const corpus = hash(plan);
const protocol = "writ-bench-sql-v1";
const report: Report = {
  protocol,
  mode,
  seed,
  corpus,
  versions,
  started: new Date().toISOString(),
  finished: "",
  pairs: [],
};
if (values.resume) {
  const existing: Report = JSON.parse(readFileSync(dest, "utf8"));
  if (
    (existing.corpus !== corpus &&
      existing.corpus !== hash(plan.slice(0, existing.pairs.length))) ||
    existing.protocol !== protocol ||
    existing.mode !== mode ||
    hash(existing.versions) !== hash(versions) ||
    existing.seed !== seed ||
    existing.pairs.some((p, i) => plan[i]?.task.id !== p.id || plan[i]?.first !== p.first)
  )
    throw new Error("Incompatible checkpoint.");
  Object.assign(report, existing, { corpus, finished: "" });
} else if (existsSync(dest)) {
  const existing = JSON.parse(readFileSync(dest, "utf8"));
  if (values.live || existing?.mode !== "reference" || existing.protocol !== protocol) {
    throw new Error("Use --resume or a new --out directory to preserve prior results.");
  }
}
mkdirSync(out, { recursive: true, mode: 0o700 });
function save() {
  writeFileSync(`${dest}.tmp`, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${dest}.tmp`, dest);
  writeFileSync(join(out, "report.md"), markdown(report));
}
console.log(`Writ Bench • ${mode} • ${limit} pairs • ${out}`);
for (const { task } of plan) {
  for (const p of [task.source, task.target]) {
    const checked = await grade(p, p.reference);
    if (!checked.passed)
      throw new Error(`Reference failed preflight: ${task.id} ${checked.failure}`);
  }
}
if (!values.resume) save();
for (const { task, first } of plan.slice(report.pairs.length)) {
  const i = report.pairs.length + 1;
  const { pair, recordings } = await evaluate(
    task,
    first,
    values.live ? live : reference(task),
    (stage) => console.log(`[${i}/${limit}] ${task.id} • ${stage}`),
  );
  if (
    report.pairs[0] &&
    pair.control.attempts[0]?.model !== report.pairs[0].control.attempts[0]?.model
  )
    throw new Error("Worker model changed. Repeat with a consistent model.");
  writeFileSync(join(out, `${task.id}.json`), JSON.stringify(recordings, null, 2), { mode: 0o600 });
  report.pairs.push(pair);
  save();
}
report.finished = new Date().toISOString();
save();
console.log(summarize(report.pairs));
