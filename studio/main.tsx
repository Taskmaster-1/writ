import {
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  Play,
  RefreshCw,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { pageAt } from "../src/pages";
import type { Run } from "../src/types";
import { Bench } from "./bench";
import { Checks, Library, Runs } from "./browse";
import { Connect, Drawer } from "./details";
import { Agents, Overview } from "./flow";
import { link, type Page, pages, route } from "./model";
import { Navigation } from "./navigation";
import { Avatar, Brand } from "./shared";
import { useWorkspace } from "./workspace";
import "./main.css";

const descriptions = {
  library: "Find reusable plans and inspect the runs that verified them.",
  runs: "Review attempts, evidence and failure lessons from the latest 200 runs.",
  agents:
    "Explore each agent’s contributions and the strategies they’ve reused across recent runs.",
  checks: "See how Writ verifies the outcome for each goal.",
  bench: "Compare the same agent on the same tasks, with and without verified experience.",
  connect: "",
};
type Workspace = ReturnType<typeof useWorkspace>;

function Login({ busy, load, error, locked }: Workspace) {
  const [value, setValue] = useState("");
  return (
    <main className="login">
      <div className="auth-box">
        <Brand />
        {locked ? (
          <>
            <h1>Open workspace</h1>
            <p>
              Enter the access token from your operator. It stays in this browser tab until you sign
              out or close the tab.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void load(false, value.trim());
              }}
            >
              <label>
                Workspace token
                <input
                  type="password"
                  required
                  autoComplete="off"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              </label>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" className="btn primary" disabled={!!busy || !value.trim()}>
                {busy ? "Connecting…" : "Open workspace"}
              </button>
            </form>
          </>
        ) : error ? (
          <>
            <p role="alert">{error}</p>
            <button type="button" className="btn" disabled={!!busy} onClick={() => void load()}>
              <RefreshCw size={16} />
              Try again
            </button>
          </>
        ) : (
          <p role="status" className="loading">
            <LoaderCircle className="spin" size={17} /> Opening workspace…
          </p>
        )}
      </div>
    </main>
  );
}

function Example({ run, page, dismiss }: { run: Run; page: Page; dismiss: () => void }) {
  const [done, setDone] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const timer = window.setTimeout(() => setDone(true), 1450);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <aside className="replay" aria-label="Demo result">
      <div role="status" className="replay-step" key={done ? "finish" : "start"}>
        {done ? <CircleCheck size={22} /> : <Avatar name={run.agent} />}
        <div>
          <strong>
            {done
              ? run.status === "passed"
                ? "Outcome verified"
                : "Run recorded"
              : `${run.agent} reused ${run.source?.agent ?? "an agent"}’s strategy`}
          </strong>
          <p>
            {done && run.source
              ? `${run.source.agent} → ${run.agent} · ${run.evidence?.summary}`
              : run.strategy.title}
          </p>
        </div>
      </div>
      <a href={link(page, "run", run.id)} className="text-btn" onClick={dismiss}>
        View run <ArrowUpRight size={15} />
      </a>
      <button type="button" aria-label="Dismiss result" className="icon-btn" onClick={dismiss}>
        <X size={16} />
      </button>
    </aside>
  );
}

function view() {
  const hash = window.location.hash;
  return hash
    ? route(hash)
    : { page: pageAt(window.location.pathname) ?? "overview", panel: undefined, id: undefined };
}

function App() {
  const workspace = useWorkspace();
  const { data, token, example, busy, signOut, dismiss, load, error } = workspace;
  const [{ page, panel, id }, setView] = useState(view);
  const [agent, setAgent] = useState(
    () => new URLSearchParams(window.location.search).get("agent") ?? "",
  );
  useEffect(() => {
    const change = () => setView(view());
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    document.title = `${pages[page]} · Writ`;
    window.scrollTo(0, 0);
  }, [page]);
  if (!data) return <Login {...workspace} />;
  const action = data.demo ? (
    <button
      type="button"
      className="btn primary"
      disabled={busy === "demo"}
      onClick={() => {
        dismiss();
        void load(true);
      }}
    >
      {busy === "demo" ? (
        <LoaderCircle size={15} className="spin" />
      ) : (
        <Play size={14} fill="currentColor" />
      )}
      {busy === "demo" ? "Running…" : "Run demo"}
    </button>
  ) : null;
  return (
    <div className="shell">
      <Navigation data={data} page={page} offline={!!error} signOut={token ? signOut : undefined} />
      <main className="content">
        {error && (
          <div role="alert" className="error-banner">
            <CircleAlert size={16} />
            {error} Showing the last available data.{" "}
            <button
              type="button"
              className="text-btn"
              disabled={!!busy}
              onClick={() => void load()}
            >
              Retry
            </button>
          </div>
        )}
        <div key={page} className="screen">
          {page !== "overview" && page !== "connect" && (
            <div className="heading">
              <div>
                <h1>{pages[page]}</h1>
                <p>{descriptions[page]}</p>
              </div>
              {page !== "bench" && action}
            </div>
          )}
          {page === "overview" && <Overview data={data} active={busy === "demo"} action={action} />}
          {page === "library" && <Library data={data} />}
          {page === "agents" && <Agents data={data} />}
          {page === "runs" && (
            <Runs
              data={data}
              agent={agent}
              clearAgent={() => {
                setAgent("");
                history.replaceState(null, "", "/runs");
              }}
            />
          )}
          {page === "checks" && <Checks data={data} />}
          {page === "bench" && <Bench />}
          {page === "connect" && (
            <section className="surface panel-body setup-page">
              <Connect demo={data.demo} />
            </section>
          )}
        </div>
      </main>
      {example && <Example key={example.id} run={example} page={page} dismiss={dismiss} />}
      {panel && (
        <Drawer
          key={`${panel}/${id}`}
          data={data}
          token={token}
          page={page}
          panel={panel}
          id={id}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
