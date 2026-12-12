import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authenticate, issue, revoke } from "./access";
import { createApp } from "./app";
import { init, openLocal } from "./local";
import type { Memory } from "./memory";
import { remoteApi } from "./transport/remote";

let root: string;
let path: string;
let memory: Memory;
const origin = "http://127.0.0.1:8787";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "writ-http-"));
  path = join(root, "writ.config.json");
  init(path);
  memory = openLocal(path);
});
afterEach(() => {
  memory.close();
  rmSync(root, { recursive: true, force: true });
});

test("issued identities are unique and revocable without restarting the server", async () => {
  const server = createApp(memory, 8787, { path });
  const key = issue(path, "Hazel", false);
  const viewer = issue(path, "Reader", true);
  expect(() => issue(path, "Hazel", true)).toThrow("already exists");
  expect(authenticate(path, key)).toEqual({ name: "Hazel", readOnly: false });
  expect(authenticate(path, `${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`)).toBeNull();
  const keys = join(root, ".writ", "keys");
  for (const file of readdirSync(keys))
    expect(readFileSync(join(keys, file), "utf8")).not.toContain(key);
  const api = remoteApi(origin, key, server);
  const observer = remoteApi(origin, viewer, server);
  const run = await api.start({
    goal: "export",
    strategy: { title: "Canonicalize", steps: ["Normalize"] },
    requestId: "demo",
  });
  expect((await observer.snapshot({})).runs[0]?.agent).toBe("Hazel");
  await expect(observer.verify({ id: run.id })).rejects.toMatchObject({ status: 403 });
  revoke(path, "Hazel");
  await expect(api.snapshot({})).rejects.toMatchObject({ status: 401 });
  await expect(remoteApi(origin, "", server).snapshot({})).rejects.toMatchObject({ status: 401 });
  expect(
    (await remoteApi(origin, issue(path, "Hazel", false), server).inspect({ id: run.id })).agent,
  ).toBe("Hazel");
});

test("the demo is explicit and loopback-only, and probes do not reveal workspace data", async () => {
  const server = createApp(memory, 8787, { path, publicUrl: "https://team.example" });
  const demo = createApp(memory, 8787, { demo: () => memory.agent("Demo").snapshot({}) });
  const req = (url: string, from: string) =>
    new Request(`${url}/api/snapshot`, { headers: { origin: from } });
  expect((await server(req(origin, "https://elsewhere.test"))).status).toBe(403);
  expect((await demo(req("http://other.test", "http://other.test"))).status).toBe(403);
  expect((await demo(req(origin, "null"))).status).toBe(403);
  expect((await demo(req(origin, origin))).status).toBe(200);
  expect((await server(req("https://team.example", "https://team.example"))).status).toBe(401);
  expect(() => createApp(memory, 8787, { path, publicUrl: "http://team.example" })).toThrow();
  expect(await (await server(new Request(`${origin}/health`))).json()).toEqual({ ok: true });
  expect((await server(new Request(`${origin}/.writ/experience.sqlite`))).status).toBe(404);
});
