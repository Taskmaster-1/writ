import { expect, test } from "bun:test";
import type { AgentAPI, Snapshot } from "../types";
import { createApi, remoteApi } from "./index";

const snapshot: Snapshot = { workspace: "test", demo: false, goals: [], runs: [], strategies: [] };
async function unexpected(): Promise<never> {
  throw new Error("private-server-detail");
}
const api: AgentAPI = {
  snapshot: async () => snapshot,
  goals: async () => [],
  recall: unexpected,
  start: unexpected,
  reuse: unexpected,
  fail: unexpected,
  verify: unexpected,
  inspect: unexpected,
};
const authenticate = (token: string) =>
  ["observer", "worker"].includes(token) ? { api, readOnly: token === "observer" } : null;
const handler = createApi({ authenticate });
const url = "http://localhost:8790";

function post(name: string, input: unknown, token = "worker") {
  return new Request(`${url}/api/${name}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

test("a header identifies each caller, responses are private and read-only tokens cannot mutate", async () => {
  for (const query of ["", "?token=worker"]) {
    const res = await handler(new Request(`${url}/api/snapshot${query}`));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("Bearer");
  }
  expect((await handler(post("start", {}, "unknown"))).status).toBe(401);
  const headers = { authorization: "Bearer observer" };
  const result = await handler(new Request(`${url}/api/snapshot`, { headers }));
  expect(await result.json()).toEqual(snapshot);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(result.headers.has("access-control-allow-origin")).toBe(false);
  expect((await handler(new Request(`${url}/api/start`, { headers }))).status).toBe(405);
  expect((await handler(post("constructor", {}))).status).toBe(404);
  for (const action of ["start", "reuse", "verify", "fail"]) {
    expect((await handler(post(action, {}, "observer"))).status).toBe(403);
  }
  expect((await handler(post("goals", {}, "observer"))).status).toBe(200);
});

test("the demo route is opt-in and a broken Authorization header cannot fall back to anonymous", async () => {
  expect((await handler(post("demo", {}))).status).toBe(404);
  const demo = createApi({
    authenticate: (token) => (token === "" ? { api, readOnly: false } : authenticate(token)),
    demo: async () => ({ ...snapshot, demo: true }),
  });
  const req = new Request(`${url}/api/demo`, { method: "POST" });
  expect(await (await demo(req)).json()).toEqual({ ...snapshot, demo: true });
  expect((await demo(post("demo", {}, "observer"))).status).toBe(403);
  expect((await demo(post("demo", { goal: "invalid" }))).status).toBe(400);
  const malformed = post("demo", {});
  malformed.headers.set("authorization", "Basic invalid");
  expect((await demo(malformed)).status).toBe(401);
  expect(await remoteApi(url, "", demo).goals({})).toEqual([]);
});

test("rejects malformed JSON, oversized streams and unknown fields before dispatch", async () => {
  const request = post("goals", {});
  request.headers.set("content-type", "text/plain");
  expect((await handler(request)).status).toBe(415);
  const { headers } = post("goals", {});
  const malformed = new Request(`${url}/api/goals`, { method: "POST", headers, body: "{bad" });
  expect((await handler(malformed)).status).toBe(400);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(64 * 1024));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  });
  const oversize = new Request(`${url}/api/start`, { method: "POST", headers, body: stream });
  expect((await handler(oversize)).status).toBe(413);
  const extra = await handler(post("verify", { id: crypto.randomUUID(), passed: true }));
  expect(extra.status).toBe(400);
  expect(await extra.text()).not.toContain("passed");
});

test("sanitizes internal failures and propagates structured request errors through the client", async () => {
  const res = await handler(post("recall", { goal: "report" }));
  expect(res.status).toBe(500);
  expect(await res.text()).not.toContain("private-server-detail");
  const readonly = remoteApi(url, "observer", handler);
  await expect(readonly.verify({ id: crypto.randomUUID() })).rejects.toMatchObject({
    code: "forbidden",
    status: 403,
  });
  const remote = remoteApi(url, "worker", async () => {
    throw new Error("private-client-detail");
  });
  await expect(remote.goals({})).rejects.toMatchObject({ code: "unavailable", status: 502 });
});

test("the remote adapter only accepts trusted origin forms and refuses redirects", async () => {
  for (const unsafe of [
    "bad-url",
    "http://example.test",
    "https://user:pass@example.test",
    "https://example.test/foo",
  ]) {
    expect(() => remoteApi(unsafe, "token")).toThrow();
  }
  expect(() => remoteApi("https://example.test", "")).toThrow();
  const client = remoteApi("https://example.test", "worker", async (request) => {
    expect(request.redirect).toBe("error");
    expect(request.headers.get("authorization")).toBe("Bearer worker");
    return handler(request);
  });
  expect(await client.snapshot({})).toEqual(snapshot);
});
