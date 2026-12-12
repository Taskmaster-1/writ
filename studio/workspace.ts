import { useCallback, useEffect, useRef, useState } from "react";
import type { Run, Snapshot } from "../src/types";

const sessionKey = "writ.access";

function storedToken(value?: string) {
  try {
    if (value === "") sessionStorage.removeItem(sessionKey);
    else if (value) sessionStorage.setItem(sessionKey, value);
    return sessionStorage.getItem(sessionKey) ?? "";
  } catch {
    return ""; // Browsers with storage disabled still support this session in memory.
  }
}

class Rejected extends Error {}

export async function request<T>(
  endpoint: "snapshot" | "demo" | "inspect",
  token: string,
  signal: AbortSignal,
  id?: string,
): Promise<T> {
  const post = endpoint !== "snapshot";
  const response = await fetch(`/api/${endpoint}`, {
    method: post ? "POST" : "GET",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(post ? { "content-type": "application/json" } : {}),
    },
    body: post ? JSON.stringify(id ? { id } : {}) : undefined,
  });
  if (response.status === 401) throw new Rejected();
  const result = await response.json();
  if (!response.ok) throw new Error(result?.error?.message || "Could not read the workspace.");
  return result;
}

export function useWorkspace() {
  const [token, setToken] = useState(() => storedToken());
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState<"demo" | "snapshot" | null>(null);
  const [example, setExample] = useState<Run>();
  const current = useRef<AbortController | null>(null);

  const signOut = useCallback(() => {
    current.current?.abort();
    current.current = null;
    storedToken("");
    setToken("");
    setLocked(true);
    setData(undefined);
    setExample(undefined);
    setError("");
    setBusy(null);
  }, []);

  // Supersede stale reads when signing in or starting an example. No background
  // refresh can overwrite a successful demo or bring private data back after sign out.
  const load = useCallback(
    async (demo = false, bearer = token) => {
      if (current.current && !demo) return;
      current.current?.abort();
      const controller = new AbortController();
      current.current = controller;
      setBusy(demo ? "demo" : "snapshot");
      try {
        const snapshot = await request<Snapshot>(
          demo ? "demo" : "snapshot",
          bearer,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (bearer) storedToken(bearer);
        setLocked(false);
        setError("");
        setData(snapshot);
        setToken(bearer);
        if (demo) setExample(snapshot.runs[0]);
      } catch (e) {
        if (controller.signal.aborted) return;
        if (e instanceof Rejected) {
          signOut();
          if (bearer) setError("This token is invalid or expired.");
        } else {
          setError(
            e instanceof TypeError || e instanceof DOMException
              ? "Cannot reach Writ. Check the server and try again."
              : e instanceof Error
                ? e.message
                : "The workspace could not be loaded.",
          );
        }
      } finally {
        if (controller === current.current) {
          current.current = null;
          setBusy(null);
        }
      }
    },
    [token, signOut],
  );

  useEffect(() => {
    if (locked) return;
    const refresh = () => {
      if (!document.hidden) void load();
    };
    if (!current.current) void load();
    const interval = window.setInterval(refresh, 8000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      current.current?.abort();
      current.current = null;
    };
  }, [locked, load]);

  return {
    data,
    error,
    busy,
    token,
    locked,
    example,
    signOut,
    load,
    dismiss: () => setExample(undefined),
  };
}
