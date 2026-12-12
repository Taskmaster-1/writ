import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { issue, revoke } from "../src/access";
import { exportStrategy } from "../src/demo";
import { init } from "../src/local";
import { pages } from "../src/pages";
import { remoteApi } from "../src/transport/remote";

// Exercise the actual release bundles on a disposable workspace.
const root = mkdtempSync(join(tmpdir(), "writ-smoke-"));
const path = join(root, "writ.config.json");
const port = process.env.WRIT_TEST_PORT ?? "18579";
const url = `http://127.0.0.1:${port}`;
init(path);
const first = issue(path, "Hazel", false);
const observer = remoteApi(url, issue(path, "Atlas", true));
const client = new Client({ name: "writ-smoke", version: "1" });
const server = Bun.spawn([process.execPath, "dist/server.js"], {
  env: { WRIT_CONFIG: path, PORT: port },
  stdout: "inherit",
  stderr: "inherit",
});
try {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error("Writ failed to start.");
    const res = await fetch(`${url}/health`).catch(() => null);
    if (res?.ok) break;
    await Bun.sleep(50);
  }
  assert.equal((await fetch(`${url}/api/snapshot`)).status, 401);
  for (const route of ["/", ...Object.keys(pages).map((name) => `/${name}`)]) {
    const response = await fetch(url + route, { redirect: "error" });
    assert.equal(response.status, 200, route);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/, route);
    assert.match(await response.text(), /src="\/assets\/main\.js"/, route);
  }
  assert.equal((await fetch(`${url}/unknown-page`)).status, 404);
  const js = await fetch(`${url}/assets/main.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type") ?? "", /javascript/);
  const css = await (await fetch(`${url}/assets/main.css`)).text();
  assert.match(css, /@font-face/);
  for (const match of css.matchAll(/url\(["']?(?!data:)([^"')]+\.woff2)["']?\)/g)) {
    const font = await fetch(new URL(match[1]!, `${url}/assets/main.css`));
    assert.equal(font.status, 200);
    assert.match(font.headers.get("content-type") ?? "", /woff2/);
  }
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["dist/mcp.js"],
      env: { WRIT_URL: url, WRIT_TOKEN: first },
    }),
  );
  assert.equal((await client.listTools()).tools.length, 7);
  const start = await client.callTool({
    name: "writ_start",
    arguments: { goal: "export", strategy: exportStrategy, requestId: "example" },
  });
  const id = String((start.structuredContent as { id: string })?.id);
  assert.match(id, /^[a-f0-9-]{36}$/);
  await Bun.write(
    join(root, "artifacts", `${id}.json`),
    JSON.stringify({ customers: [{ email: "ada@example.org" }, { email: "lin@example.org" }] }),
  );
  const result = await client.callTool({ name: "writ_verify", arguments: { id } });
  assert.equal((result.structuredContent as { status: string })?.status, "passed");
  const proof = (await observer.recall({ goal: "export" })).strategies[0]?.proofId;
  assert.equal(proof, id);
  assert.equal((await observer.inspect({ id })).agent, "Hazel");
  const learner = remoteApi(url, issue(path, "Scout", false));
  const next = await learner.reuse({ proofId: id, requestId: "new-batch" });
  assert.deepEqual(next.source, { id, agent: "Hazel" });
  assert.equal(next.evidence, null);
  assert.equal((await learner.verify({ id: next.id })).status, "running");
  revoke(path, "Hazel");
  assert.equal((await client.callTool({ name: "writ_goals" })).isError, true);
  console.log("Verified a file through MCP, recalled it over HTTP, and confirmed revocation.");
} finally {
  await client.close();
  server.kill();
  await server.exited;
  rmSync(root, { recursive: true, force: true });
}
