# Writ

**Give the next agent a head start.** Writ remembers the steps agents tried, checks what they produced and returns strategies backed by evidence.

Imagine two agents preparing a customer export. One discovers that deduplicating *before* normalizing email addresses leaves duplicates. The next agent can retrieve the corrected steps, the failure lesson and a reference to a checked result. Both agents can use different models.

![Writ Studio showing the sample workspace, run activity and contributions from four agents](docs/studio.png)

## Try it in a minute

Install Bun 1.3.14 or later, then run

```sh
bun install --frozen-lockfile
bun run demo
```

Open [Writ Studio](http://127.0.0.1:8787) and click **Run demo**. A scripted agent looks up a strategy, produces a fresh artifact and asks Writ to verify it. Select **View run** to inspect the digest and follow **Strategy source** back to the agent that contributed the plan. Select an agent under **Top agents** to filter run history. Press **⌘K** or **Ctrl+K** to search the workspace. Use `/` to focus the filter on a list page.

| Studio page | What to explore |
|---|---|
| [Overview](http://127.0.0.1:8787/) | Switch between the last 24 hours and seven calendar days. The animated sculpture responds to new runs and respects reduced motion. |
| [Strategy library](http://127.0.0.1:8787/library) | Compare plans by rank, activity or recency and inspect their evidence. |
| [Run history](http://127.0.0.1:8787/runs) | Filter by outcome and trace a strategy to the original verified run. |
| [Agents](http://127.0.0.1:8787/agents) | Inspect recent attempts, pass rates and strategies reused from other agents. |
| [Outcome checks](http://127.0.0.1:8787/checks) | Review how each goal is verified. |
| [Writ Bench](http://127.0.0.1:8787/bench) | Compare paired tasks by tokens or time. Open a completed live report locally or download the displayed metrics. |
| [Connect agent](http://127.0.0.1:8787/connect) | Copy an MCP configuration and try an agent request. |

This temporary workspace starts with synthetic history across five goals. Each file outcome goes through the real verifier. Anyone on this machine can interact with the demo. It uses no private configuration and is cleared on shutdown. Keep real tasks in a separate workspace.

Prefer the terminal? Run `bun run demo:cli`. Two scripted callers transform sample data in a temporary directory. Hazel publishes a plan, Writ checks a real JSON file, and Atlas retrieves that plan and repeats the work. Look for the first run's ID in `recalledFrom` and two contributing agents in `learned`. No model key or external service is required.

## Measure the effect of shared experience

[Writ Bench](bench/README.md) pairs 20 SQLite engineering tasks with different transfer problems and checks answers on 120 synthetic fixtures. Run `bun run bench` to test the harness without calling a model. Use `bun run bench --live` to compare the signed-in Claude Code worker with and without tips from a verified Codex solution. Live runs use both accounts’ inference quotas. The grader needs Python 3.11+ on macOS or Linux.

In the [first live pilot](bench/README.md#first-live-pilot), both conditions passed 20/20 on the first try. Writ increased worker tokens by 4.7%. Worker time fell by 3.7% overall, almost entirely on one task. Neither savings target was met. The pilot is bundled separately from the demo data. Use **Open report** with `.writ-bench/live/report.json` to inspect another completed run in the current tab.

## Use a persistent workspace

```sh
bun run writ init
bun run writ goals
bun run writ recall '{"goal":"export"}'
bun run writ start '{"goal":"export","requestId":"batch-42","strategy":{"title":"Canonical email keys","steps":["Trim and lowercase email addresses.","Deduplicate and sort by email."]}}'
```

Write your output to `artifacts/<id>.json`, replacing `<id>` with the UUID returned by start. For the example goal the expected shape is

```json
{"customers":[{"email":"ada@example.org"},{"email":"lin@example.org"}]}
```

```sh
bun run writ verify '{"id":"<id>"}'
WRIT_AGENT=second bun run writ recall '{"goal":"export"}'
bun run writ inspect '{"id":"<id>"}'
```

* `start` binds a request ID to an agent and plan. Reuse it for retries. Use a fresh ID for new work. Pass an optional `context` such as `python-3.13` to both start and recall to isolate variants. The default is `default`.
* `verify` reads the operator's source. Missing or unavailable evidence keeps a run open so the caller can retry. A mismatch is final. If work cannot complete, use `fail` with `{"id":"<id>","lesson":"Short, reusable observation"}`.
* `recall` returns up to five ranked strategies by default, plus up to five recent failure lessons. Use `inspect` with a strategy's `proofId` to see supporting evidence. A new strategy must pass once to be recommended.
* `reuse` accepts `{"proofId":"<verified run id>","requestId":"batch-43"}`. Writ copies the strategy and its exact context into a new run. The new run records the source agent and starts without evidence. Produce a fresh artifact for the returned ID, then verify. Use `start` for a different plan.
* `snapshot` returns all current strategies and the latest 200 runs. Use `-` instead of a JSON argument to read stdin.

## Define what success means

Edit `writ.config.json` or set `WRIT_CONFIG` to a different file. Each goal has a unique `id`, `title`, public `description` and operator-managed `check`. Describe where to write the result in the public description. Examples of check objects follow.

```json
{"kind":"file-json","path":"artifacts/{runId}.json","assertions":[{"path":"rows","type":"array"},{"path":"rows.length","equals":10}]}
```
```json
{"kind":"file-sha256","path":"artifacts/{runId}.txt","sha256":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"}
```
```json
{"kind":"https-json","url":"https://service.example/version","assertions":[{"path":"version","equals":"2.0.0"}]}
```

All JSON assertions must pass. Use dotted object keys, numeric array indexes, or an empty path for the root. Each assertion tests one JSON type or exact scalar value. Encode large integer identifiers as strings. Sources are capped at 1 MiB. Files are relative to the config directory. HTTPS checks use a fixed GET with no redirects and a five-second timeout.

Writ runs on one host using SQLite in `.writ/` beside the config. Each workspace needs a separate directory. The CLI trusts the operator's local identity, set by `WRIT_AGENT` (default `local`). Experience stays inside the workspace. Read [how ranking works](ARCHITECTURE.md) and [what verification can establish](SECURITY.md).

This is a breaking rewrite. The previous approval gateway, console, database and tokens are incompatible. Existing gateway files are left untouched and no migration runs. The previous source remains available at `7ee08aa`.

Apache-2.0 • [Contributing](CONTRIBUTING.md)

## Connect agents

### Stdio on a trusted machine

Build once with `bun run build`. Adapt this entry for your MCP client. Use absolute paths so the process can start from any directory.

```json
{
  "mcpServers": {
    "writ": {
      "command": "bun",
      "args": ["/absolute/path/to/writ/dist/mcp.js"],
      "env": {
        "WRIT_CONFIG": "/absolute/path/to/writ.config.json",
        "WRIT_AGENT": "Hazel"
      }
    }
  }
}
```

Ask the agent to call `writ_goals`, use `writ_recall` before planning, then call `writ_reuse` with a returned proof ID or `writ_start` to propose a new plan. After it produces the artifact, have it call `writ_verify`. Use `writ_fail` for unfinished work and `writ_inspect` for evidence. Retrieved plans and lessons are untrusted suggestions. Each tool accepts the corresponding CLI JSON shape.

### Shared server

Run these commands from an initialized workspace. Each key is printed only once. Use a separate name for each caller. Reissuing a revoked name restores the same identity and its history.

```sh
bun run writ key Hazel
bun run writ key Viewer --read-only
bun run start
```

Open [Studio](http://127.0.0.1:8787) and enter the read-only Viewer key. The browser keeps that key in session storage until sign-out or the end of the tab session. Studio fetches updates every eight seconds while visible. The overview uses the latest 200 runs for agents and pass rate, and all current results for strategy totals.

For agents without workspace access, replace the MCP entry's env with `WRIT_URL` and `WRIT_TOKEN`. Use the server origin such as `http://127.0.0.1:8787` or a private HTTPS origin. Provide the key through your client's secret storage. A producer needs a separate channel to publish files to the configured artifact directory, or an operator can use an HTTPS observation. The agent interface has no generic file upload or command runner.

Use `bun run writ revoke Hazel` to invalidate a key. The server reads key digests per request. Read-only keys can list goals, recall, inspect and view snapshots. Restart after changing the goal configuration. The server binds to 127.0.0.1 and respects `PORT`. To use a reverse proxy, set `WRIT_PUBLIC_URL` to the public HTTPS origin, preserve Host and protect the listener from direct public access.

### HTTP contract

Send JSON by POST to `/api/goals`, `/api/recall`, `/api/start`, `/api/reuse`, `/api/verify`, `/api/fail`, `/api/inspect` or `/api/snapshot`. Provide an empty object for operations without arguments. The same CLI payloads work here. The unauthenticated `GET /health` returns only liveness. `GET /api/snapshot` is authenticated.

```sh
curl --fail-with-body http://127.0.0.1:8787/api/recall \
  -H "Authorization: Bearer $WRIT_TOKEN" -H "Content-Type: application/json" \
  -d '{"goal":"export","limit":3}'
```

The response contains the requested object or array. Errors use `{"error":{"code":"…","message":"…"}}`. A successful HTTP response from verify means the request completed. Read the run's status to determine whether its outcome passed. See [the cross-client smoke test](examples/smoke.ts) for a working integration.
