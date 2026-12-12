import { z } from "zod";
import { parse } from "../inputs";
import { type AgentAPI, type Snapshot, WritError } from "../types";
import { readJson } from "./body";
import { publicError, tools } from "./tools";

interface Options {
  authenticate: (token: string) => { api: AgentAPI; readOnly: boolean } | null;
  demo?: () => Promise<Snapshot>;
}

interface Action {
  readOnly: boolean;
  run(api: AgentAPI, input: unknown): Promise<object>;
}

function json(value: unknown, status = 200, extra?: Record<string, string>) {
  return Response.json(value, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra },
  });
}

/** Mount under /api/. Only an explicitly configured demo can accept anonymous requests. */
export function createApi({ authenticate, demo }: Options) {
  const routes = new Map<string, Action>();
  for (const [name, tool] of Object.entries(tools)) routes.set(`/api/${name}`, tool);
  if (demo) {
    routes.set("/api/demo", {
      readOnly: false,
      run(_api, input) {
        parse(z.strictObject({}), input);
        return demo();
      },
    });
  }

  return async (request: Request): Promise<Response> => {
    try {
      const authorization = request.headers.get("authorization");
      const token = authorization === null ? "" : /^Bearer ([!-~]+)$/i.exec(authorization)?.[1];
      const actor = token === undefined ? null : authenticate(token);
      if (!actor) {
        throw new WritError("unauthorized", "Supply a valid Writ bearer token.", 401);
      }

      const path = new URL(request.url).pathname;
      const action = routes.get(path);
      if (!action) throw new WritError("not_found", "Unknown endpoint.", 404);
      const snapshot = path === "/api/snapshot";
      if (request.method === "GET" && snapshot) return json(await actor.api.snapshot({}));
      if (request.method !== "POST") {
        return json(
          { error: { code: "method_not_allowed", message: "Unsupported HTTP method." } },
          405,
          { allow: snapshot ? "GET, POST" : "POST" },
        );
      }
      if (actor.readOnly && !action.readOnly) {
        throw new WritError("forbidden", "This token grants read-only access.", 403);
      }
      const noArgs =
        path === "/api/demo" && (!request.body || request.headers.get("content-length") === "0");
      return json(await action.run(actor.api, noArgs ? {} : await readJson(request)));
    } catch (error) {
      const { code, message, status } = publicError(error);
      return json(
        { error: { code, message } },
        status,
        status === 401 ? { "www-authenticate": 'Bearer realm="writ"' } : undefined,
      );
    }
  };
}
