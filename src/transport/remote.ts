import { type AgentAPI, WritError } from "../types";

function endpoint(url: string, token: string) {
  let base: URL;
  try {
    base = new URL(url);
  } catch {
    throw new Error("Invalid Writ server URL.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    (base.protocol !== "https:" && !(local && base.protocol === "http:"))
  ) {
    throw new Error(
      "Use a Writ HTTPS origin or a local HTTP origin, without a path or credentials.",
    );
  }
  if (!(local && !token) && !/^[!-~]+$/.test(token)) {
    throw new Error("A valid Writ token is required.");
  }
  return base.origin;
}

/** For stdio agents sharing one Writ server. Never follow redirects with agent credentials. */
export function remoteApi(
  url: string,
  token: string,
  send: (request: Request) => Promise<Response> = (request) => fetch(request),
): AgentAPI {
  const origin = endpoint(url, token);
  async function post<T>(name: keyof AgentAPI, input: unknown): Promise<T> {
    const request = new Request(`${origin}/api/${name}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(60_000),
      redirect: "error",
    });
    let response: Response;
    let result: unknown;
    try {
      response = await send(request);
      result = await response.json();
    } catch {
      throw new WritError("unavailable", "No valid response from the Writ server.", 502);
    }
    if (response.ok) {
      if (result && typeof result === "object" && Array.isArray(result) === (name === "goals")) {
        return result as T;
      }
      throw new WritError("unavailable", "Unexpected Writ response.", 502);
    }
    // Ignore HTML or unrelated error objects from proxies.
    const error = (result as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    if (typeof error?.code === "string" && typeof error.message === "string") {
      throw new WritError(error.code, error.message, response.status);
    }
    throw new WritError("unavailable", "The Writ server rejected the request.", 502);
  }

  return {
    goals: (data) => post("goals", data),
    recall: (data) => post("recall", data),
    start: (data) => post("start", data),
    reuse: (data) => post("reuse", data),
    verify: (data) => post("verify", data),
    fail: (data) => post("fail", data),
    inspect: (data) => post("inspect", data),
    snapshot: (data) => post("snapshot", data),
  };
}
