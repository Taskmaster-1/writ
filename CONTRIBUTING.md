# Contributing to Writ

Read [the architecture](ARCHITECTURE.md) first. Use Bun 1.3.14 or newer and Python 3.11+ on macOS or Linux for the benchmark tests. Install with `bun install --frozen-lockfile`.

Keep tests next to the implementation. Exercise the public agent contract for changes to ranking, checks or persistence. Use synthetic artifacts in temporary directories and mock remote observations.

Before opening a PR run `bun run lint`, `bun run typecheck`, `bun test`, `bun run bench`, `bun run build` and `bun dist/cli.js demo`. Document changes to what agents see or what an operator needs to trust.

Run `bun examples/smoke.ts` after the build to exercise stdio and HTTP on loopback. Set `WRIT_TEST_PORT` to override the test port.
