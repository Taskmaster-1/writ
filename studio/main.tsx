import {
  Activity,
  ArrowUpRight,
  BadgeCheck,
  BookOpen,
  CircleAlert,
  CircleCheck,
  FlaskConical,
  LoaderCircle,
  LogOut,
  Play,
  Plug,
  RefreshCw,
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Run } from "../src/types";
import { Checks, Library, Runs } from "./browse";
import { Drawer } from "./details";
import { Overview } from "./flow";
import { link, type Page, pages, route } from "./model";
import { Avatar, Brand } from "./shared";
import { useWorkspace } from "./workspace";
import "./main.css";

const navigation = [
  { key: "library", label: "Library", icon: BookOpen },
  { key: "runs", label: "Runs", icon: Activity },
  { key: "checks", label: "Checks", icon: BadgeCheck },
] as const;

const descriptions = {
  library: "Strategies your agents can reuse, backed by verified outcomes.",
  runs: "Follow attempts, review failure notes and inspect the evidence from each check.",
  checks: "Your workspace defines what a successful outcome looks like for each goal.",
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

function App() {
  const workspace = useWorkspace();
  const { data, error, busy, signOut, load, token, example, dismiss } = workspace;
  const [{ page, panel, id }, setView] = useState(() => route(window.location.hash));
  const [agent, setAgent] = useState("");
  useEffect(() => {
    const change = () => {
      const next = route(window.location.hash);
      if (next.page !== "runs") setAgent("");
      setView(next);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    document.title = `${pages[page]} · Writ`;
    window.scrollTo(0, 0);
  }, [page]);

  if (!data) return <Login {...workspace} />;
  function filterAgent(name: string) {
    setAgent(name);
    window.location.hash = "runs";
  }

  return (
    <>
      <header className="top">
        <div className="container masthead">
          <Brand />
          <nav aria-label="Workspace">
            {navigation.map(({ key, label, icon: Icon }) => (
              <a
                key={key}
                href={`#${key}`}
                aria-current={page === key ? "page" : undefined}
                onClick={() => setAgent("")}
              >
                <Icon size={17} />
                {label}
              </a>
            ))}
          </nav>
          <div className="tools-right">
            <span
              className={`sync ${error ? "offline" : ""}`}
              title={error || "Refreshes every 8 seconds"}
            >
              <i />
              {error ? "Offline" : data.demo ? "Live demo" : "Live"}
            </span>
            <a href={link(page, "connect")} className="btn">
              <Terminal size={16} />
              Connect agent
            </a>
            {token && (
              <button
                type="button"
                className="icon-btn"
                onClick={signOut}
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut size={17} />
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="container">
        {error && (
          <div className="error-banner" role="alert">
            <CircleAlert size={18} />
            {error} Showing the last available data.
            <button
              className="text-btn"
              type="button"
              disabled={!!busy}
              onClick={() => void load()}
            >
              Retry
            </button>
          </div>
        )}
        <section className="headline">
          <div>
            <h1>{pages[page]}</h1>
            <p>{descriptions[page]}</p>
          </div>
          {data.demo ? (
            <button
              className="btn primary"
              type="button"
              disabled={busy === "demo"}
              onClick={() => {
                dismiss();
                void load(true);
              }}
            >
              {busy === "demo" ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <Play size={15} fill="currentColor" />
              )}
              {busy === "demo" ? "Running…" : "Run demo"}
            </button>
          ) : (
            <span className="workspace-name clip" title={data.workspace}>
              <Plug size={16} />
              {data.workspace}
            </span>
          )}
        </section>
        {page === "library" ? (
          <>
            {data.runs.length > 0 && (
              <Overview data={data} active={!!example || busy === "demo"} onAgent={filterAgent} />
            )}
            <Library data={data} />
          </>
        ) : page === "runs" ? (
          <Runs data={data} agent={agent} clearAgent={() => setAgent("")} />
        ) : (
          <Checks data={data} />
        )}
        <footer>
          <span>
            {data.demo && <FlaskConical size={14} />}
            {data.demo ? "Demo workspace" : data.workspace}
          </span>
          <span>
            Showing {data.runs.length >= 200 ? "the latest 200 runs" : "runs"} for current check
            versions
          </span>
        </footer>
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
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
