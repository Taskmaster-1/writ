# How Writ learns

1. An operator defines a goal and an independent observation. A SHA-256 fingerprint of the parsed goal, including its check, identifies that revision. Configuration changes isolate earlier runs from current suggestions. Historical runs remain inspectable by ID.
2. A caller looks up an exact goal and context. Writ returns strategies and recent counterexamples, even when no strategy qualifies. There is no model, vector store or external training service.
3. The caller proposes short reusable steps before doing work or uses a current passing run as its source. Reuse preserves the original goal, context, steps and source ID. Each new run needs its own verification. Writ fingerprints the goal revision, exact context, normalized title and ordered steps. Concurrent retries of the same start share one SQLite row, keyed by agent and request ID.
4. The caller performs the actual task. Writ never interprets steps as commands. Only the initiating identity can ask Writ to verify or record a failure.
5. The verifier reads a bounded artifact or an operator-defined HTTPS resource. Writ records the result summary, timestamp and SHA-256 of observed bytes. Unavailable sources are retryable. A conditional update ensures only one terminal result wins.
6. Every closed attempt affects the next lookup. Failures include abandoned work with an agent-authored lesson. They cannot make a strategy eligible. A passing run contributes evidence and a traceable ID.

## Ranking

Within a strategy each identity contributes its observed pass fraction with weight `min(3, completed runs)`. Writ sums those weighted successes and weights, then ranks by the Wilson lower bound with z = 1.96. This favors repeated success across identities while limiting one identity's influence. Ties favor recent use, then stable ID. Scores are ranking heuristics. Correlated attempts and untrusted agents make them unsuitable as calibrated probabilities. The UI and API retain the raw counts.

## Source map

- `src/config.ts` and `src/inputs.ts` define operator and caller schemas.
- `src/memory.ts` owns the agent contract and state transitions.
- `src/ledger.ts` owns SQLite, conditional writes, active revisions and aggregation.
- `src/rank.ts` computes the score from per-agent observations.
- `src/checks/` isolates I/O and comparison logic.
- `src/local.ts`, `src/cli.ts` and `src/demo.ts` wire the local tools together.
- `src/transport/` shares validation and tool definitions between MCP stdio and HTTP. The remote client enables a stdio-only agent to use an isolated server.
- `src/app.ts` enforces allowed hosts and origins. `src/access.ts` issues random tokens and stores only SHA-256 digests and observer flags in `.writ/keys`.
- `studio/` reads workspace snapshots and supports demo replay. The seven routes in `src/pages.ts` share the entry document and support direct navigation. URL fragments identify detail panels. `scripts/build-studio.ts` bundles React, local fonts and the canvas animation. The animation pauses offscreen and respects reduced motion.
- `bench/` pairs source and transfer tasks. Only the published pilot metrics and report calculations enter the browser bundle. Studio validates local reports in memory without uploading them. Models, grading and benchmark execution stay in the CLI.
- `src/sandbox.ts` creates an isolated demo and maps known strategies to local fixture producers. The demo endpoint is absent from private workspaces.
