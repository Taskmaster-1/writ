# Writ

**Give the next agent a head start.** Writ remembers the steps agents tried, checks what they produced and returns strategies backed by evidence.

Imagine two agents preparing a customer export. One discovers that deduplicating *before* normalizing email addresses leaves duplicates. The next agent can retrieve the corrected steps, the failure lesson and a reference to a checked result. Both agents can use different models.

## Try it in a minute

Install Bun 1.3.14 or later, then run

```sh
bun install --frozen-lockfile
bun run demo
```

Two scripted callers transform sample data in a temporary directory. Hazel publishes a plan, Writ checks a real JSON file, and Atlas retrieves that plan and repeats the work. Look for the first run's ID in `recalledFrom` and two contributing agents in `learned`. No model key or external service is required.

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
* `recall` returns up to five ranked strategies by default, plus up to five recent failure lessons. Use `inspect` with a strategy's `proofId` to see supporting evidence. Reuse the exact title and steps to contribute another observation. A new strategy must pass once to be recommended.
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
