import { authenticate } from "./access";
import { studio } from "./assets";
import type { Memory } from "./memory";
import { createApi } from "./transport/http";
import type { Snapshot } from "./types";

type Access =
  | { path: string; publicUrl?: string; demo?: never }
  | { demo: () => Promise<Snapshot>; path?: never; publicUrl?: never };

export function createApp(memory: Memory, port: number, options: Access) {
  const hosts = new Map([
    [`127.0.0.1:${port}`, `http://127.0.0.1:${port}`],
    [`localhost:${port}`, `http://localhost:${port}`],
  ]);
  if (options.publicUrl) {
    const url = new URL(options.publicUrl);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      throw new Error("WRIT_PUBLIC_URL must be a bare HTTPS origin.");
    hosts.set(url.host, url.origin);
  }
  const api = createApi({
    authenticate(token) {
      if (options.demo) return token ? null : { api: memory.agent("Guest"), readOnly: false };
      const identity = authenticate(options.path, token);
      return identity ? { api: memory.agent(identity.name), readOnly: identity.readOnly } : null;
    },
    demo: options.demo,
  });
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const host = request.headers.get("host") ?? url.host;
    const origin = request.headers.get("origin");
    const expected = hosts.get(host);
    if (!expected || (origin !== null && origin !== expected)) {
      return Response.json(
        { error: { code: "forbidden", message: "Unexpected host or origin." } },
        { status: 403 },
      );
    }
    if (url.pathname.startsWith("/api/")) return api(request);
    if (url.pathname === "/health" && request.method === "GET") return Response.json({ ok: true });
    return studio(request);
  };
}
