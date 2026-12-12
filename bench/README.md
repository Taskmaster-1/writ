# Writ Bench

Does verified advice from one agent help a different agent complete a related task? This suite measures the transfer of **short implementation tips** between two model CLIs. It covers 20 SQLite engineering problems, from event sessions and time windows to inventory allocation, as-of joins and recursive hierarchies. It does not measure whole-repository coding performance or model training.

## First live pilot

On December 12, 2026, both conditions passed all 20 tasks on the first try. The worker used 32,498 tokens with Writ and 31,041 without it. The tips added 1,942 input tokens and cut 485 output tokens. Only four tasks used fewer total tokens. Worker time fell from 172.684 to 166.240 seconds, but the sessions task alone accounted for 6.349 of the 6.444 seconds saved. Ten tasks ran faster. The median paired time rose by 16 ms. Neither target was reached. With no retries, the run tells us nothing about repeated errors.

We extended the pilot in blocks of four, with one eligible plan per family and one attempt per condition. This tests short advice on a preselected match. A harder follow-up should include competing strategies and problems where the unaided agent sometimes fails. Teacher setup added 304,354 tokens and 162.758 seconds, accounted for separately. Codex used the CLI default model. The worker was `claude-fable-5-1`. See the [task table](results/pilot.md) and [recorded metrics and hashes](results/pilot.json). Raw answers stay local.

## Run locally

Use Bun 1.3.14+, macOS or Linux, and Python 3.11+ with SQLite 3.32+ and window functions. The grader uses the Python standard library. From the repository root, install with `bun install --frozen-lockfile`.

| Command | Purpose |
|---|---|
| `bun run bench` | Run all references through the offline harness. Zero model calls. |
| `bun run bench --live --limit 2 --out .writ-bench/trial` | Pilot two pairs using signed-in Codex CLI and Claude Code. |
| `bun run bench --live` | Run the full paired experiment, using both accounts’ inference quotas. |
| `bun run bench --live --resume` | Continue after an interruption from the last completed pair. |
| `bun run bench --live --seed 42 --out .writ-bench/replication` | Change task order and which condition goes first. |

Expect 60–120 requests for a full live run. The CLI stops on provider errors or missing usage. A partially completed pair is rerun in full on resume. Keep the seed, versions and task selection consistent. Local outputs are in `.writ-bench/live` or `.writ-bench/reference` unless overridden. Each directory contains a Markdown report, a machine-readable report with attempt metrics, and separate local SQL recordings. Use a fresh directory for each independent run. Never treat offline reference runs as model results.

## Protocol

1. Each family contains a source problem and a transfer problem with different tables, data and business rules. A reference query must match all three hand-worked fixtures for each problem before evaluation starts.
2. Codex receives only the source prompt and proposes a query and short reusable tips. The controller checks the query in fresh SQLite databases and writes a verdict with hashes into a temporary operator-owned file. Writ reads this independently of the model and admits only passing plans. The check covers the query output. The tips themselves remain untrusted.
3. Claude Code receives the held-out prompt twice in new sessions. The control has no memory. The other condition adds the steps returned by Writ recall and reuse. The task, worker model, format, feedback and retry budget are otherwise identical. If teaching fails, the pair remains in the results with no hint. The controller uses Writ's local API, so the experiment excludes network and MCP client overhead.
4. Each CLI call runs in an empty temporary directory. Claude Code has no tools, Codex uses an ephemeral read-only session, and unexpected Codex tool events abort evaluation. Model prompts contain no fixtures, reference SQL or prior arm output. On failure each condition gets one retry with its own query and a coarse error category. Grading checks result shape, order, duplicates and values.
5. Run order is seeded within blocks of four tasks. The first condition alternates across tasks. The harness creates a new isolated Writ memory per pair. The teacher is measured separately from the per-use cost of an already verified plan.

## Read the results

Pass rates use all completed pairs, with first attempts and final outcomes reported separately. Repeated errors are failed retries with an identical grader fingerprint. Wrong results use the failed fixtures and digests of returned rows. Invalid SQL and policy or resource failures use broader categories. If there are no retries, repeated errors cannot be compared.

Token counts use the CLIs' reported input and output, including Claude cache reads and writes. Token totals are counts, not prices. Wall time includes CLI startup, model latency, grading, retry time and applicable Writ operations. Savings are `100 × (control total − Writ total) / control total`. The exploratory goals are at least 30% fewer tokens and 20% lower time without reducing final accuracy. A single run has one observation per condition per task. Runtime noise, provider caching and model changes may dominate small differences. Repeat with different seeds before generalizing.

## Grader limits

Only a single read-only SELECT or WITH query is evaluated in a bounded in-memory database. The grader restricts functions and tables, limits CPU, VM steps, heap and output size, and runs in an isolated Python process. This is a test harness for synthetic data. Run untrusted workloads in an appropriate OS sandbox. Never supply private databases or production credentials. The public corpus is held out from the prompts only, so it cannot establish absence of prior model exposure.
