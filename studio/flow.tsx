import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Cpu,
  GitBranch,
  Layers3,
  Orbit as OrbitIcon,
  Radio,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Run, Snapshot } from "../src/types";
import { link, overview, percent } from "./model";
import { Orbit } from "./orbit";
import { Avatar, agentTint, Status, Time } from "./shared";

function WindowPicker({ hours, set }: { hours: number; set: (n: number) => void }) {
  return (
    <div className="ranges">
      {[24, 168].map((v) => (
        <button type="button" key={v} aria-pressed={v === hours} onClick={() => set(v)}>
          {v === 24 ? "24H" : "7D"}
        </button>
      ))}
    </div>
  );
}

export function timeline(runs: Run[], hours: number, now: number) {
  const end = new Date(now);
  const hourly = hours === 24;
  end.setMinutes(0, 0, 0);
  if (!hourly) end.setHours(0);
  const bars = hourly ? 24 : 7;
  return Array.from({ length: bars }, (_, i) => {
    const date = new Date(end);
    if (hourly) date.setTime(date.getTime() - (bars - 1 - i) * 3600000);
    else date.setDate(date.getDate() - (bars - 1 - i));
    const next = new Date(date);
    if (hourly) next.setTime(date.getTime() + 3600000);
    else next.setDate(date.getDate() + 1);
    const group = runs.filter((r) => {
      const ms = Date.parse(r.createdAt);
      return ms >= date.getTime() && ms < next.getTime();
    });
    const count = (s: Run["status"]) => group.filter((r) => r.status === s).length;
    return {
      date: date.getTime(),
      label: hourly
        ? `${String(date.getHours()).padStart(2, "0")}:00`
        : date.toLocaleDateString("en-US", { weekday: "short" }),
      passed: count("passed"),
      failed: count("failed"),
      running: count("running"),
      total: group.length,
    };
  });
}

export function Activity({ runs }: { runs: Run[] }) {
  const [hours, set] = useState(168);
  const columns = timeline(runs, hours, Date.now());
  const peak = Math.max(1, ...columns.map((c) => c.total));
  const step = Math.ceil(peak / 3);
  const windowed = columns.reduce((n, c) => n + c.total, 0);
  const statuses = columns.some((c) => c.running)
    ? (["passed", "failed", "running"] as const)
    : (["passed", "failed"] as const);
  return (
    <section className="surface activity-chart">
      <div className="section-head">
        <h2>Run activity</h2>
        <WindowPicker hours={hours} set={set} />
      </div>
      <div className="legend">
        {statuses.map((k) => (
          <span key={k}>
            <i className={k} />
            {k}
          </span>
        ))}
        <small>{windowed} runs</small>
      </div>
      <div className="plot">
        <div className="ruler">
          {[3, 2, 1, 0].map((n) => (
            <span key={n}>{n * step}</span>
          ))}
        </div>
        <div className={`columns c${columns.length}`}>
          {columns.map((c, i) => {
            const words = `${c.label} · ${c.passed} passed, ${c.failed} failed${c.running ? `, ${c.running} running` : ""}`;
            return (
              <div key={c.date} className="col" role="img" aria-label={words} title={words}>
                <div className="stack">
                  {statuses.map((k) => (
                    <i key={k} className={k} style={{ height: `${(100 * c[k]) / (3 * step)}%` }} />
                  ))}
                </div>
                {(hours !== 24 || i % 4 === 1) && <small>{c.label}</small>}
                <div className="chart-tip">
                  <strong>{c.label}</strong>
                  {c.passed} passed · {c.failed} failed{c.running > 0 && ` · ${c.running} running`}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function actors(data: Snapshot) {
  return [...new Set(data.runs.map((r) => r.agent))]
    .map((name) => {
      const runs = data.runs.filter((r) => r.agent === name);
      const done = runs.filter((r) => r.status !== "running");
      const wins = done.filter((r) => r.status === "passed").length;
      const strategies = data.strategies.filter((s) => s.agents.includes(name));
      return {
        name,
        runs,
        strategies,
        wins,
        rate: percent(wins, done.length),
        reused: runs.filter((r) => r.source && r.source.agent !== name).length,
      };
    })
    .sort((a, b) => b.runs.length - a.runs.length || a.name.localeCompare(b.name));
}
function agentLink(name: string) {
  return `/runs?agent=${encodeURIComponent(name)}`;
}

function Contributors({ data }: { data: Snapshot }) {
  const list = actors(data);
  return (
    <section className="surface people">
      <div className="section-head">
        <h2>Top agents</h2>
        <a href="/agents">
          View all <ArrowUpRight size={15} />
        </a>
      </div>
      {list.slice(0, 4).map((a) => (
        <a key={a.name} href={agentLink(a.name)} className="contributor">
          <Avatar name={a.name} />
          <strong className="clip">{a.name}</strong>
          <span className={`micro-track tone-${agentTint(a.name)}`}>
            <i style={{ width: `${(a.runs.length / list[0]!.runs.length) * 100}%` }} />
          </span>
          <span>{a.runs.length} runs</span>
          <ChevronRight size={14} />
        </a>
      ))}
    </section>
  );
}
export function Agents({ data }: { data: Snapshot }) {
  const list = actors(data);
  if (!list.length) return <GettingStarted />;
  return (
    <div className="agent-grid">
      {list.map((a) => (
        <section className="surface agent-tile" key={a.name}>
          <div className="section-head">
            <Avatar name={a.name} />
            <h2 className="clip">{a.name}</h2>
            <Time iso={a.runs[0]!.createdAt} />
          </div>
          <dl>
            {[
              ["Runs", a.runs.length],
              ["Pass rate", a.rate],
              ["Reused", a.reused],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <p>Recent outcomes</p>
          <div className="strip">
            {a.runs
              .slice(0, 18)
              .reverse()
              .map((r) => (
                <a
                  key={r.id}
                  title={`${r.strategy.title} · ${r.status}`}
                  aria-label={`${r.strategy.title} · ${r.status}`}
                  href={link("agents", "run", r.id)}
                  className={r.status}
                >
                  <i />
                </a>
              ))}
          </div>
          <p>Verified strategies</p>
          <div className="agent-methods">
            {a.strategies.length
              ? a.strategies.map((s) => (
                  <a key={s.id} href={link("agents", "strategy", s.id)}>
                    <Layers3 size={14} />
                    <span className="clip">{s.title}</span>
                  </a>
                ))
              : "No verified results yet."}
          </div>
          <a href={agentLink(a.name)} className="text-btn">
            View run history <ArrowRight size={15} />
          </a>
        </section>
      ))}
    </div>
  );
}

export function GettingStarted() {
  return (
    <div className="surface intro">
      <Cpu size={27} />
      <h2>Waiting for the first verified run</h2>
      <p>
        Choose an outcome check and connect an agent. The first passing run makes a strategy
        available to the next agent.
      </p>
      <div>
        <a className="btn primary" href="/checks">
          Explore checks <ArrowUpRight size={14} />
        </a>
        <a href="/connect" className="text-btn">
          Connect an agent
        </a>
      </div>
    </div>
  );
}

export function Overview({
  data,
  active,
  action,
}: {
  data: Snapshot;
  active: boolean;
  action?: ReactNode;
}) {
  const { agents, rate } = overview(data);
  const latest = data.runs[0];
  const signature = latest ? `${latest.id}/${latest.status}` : "";
  const previous = useRef(signature);
  const [pulse, setPulse] = useState(false);
  useEffect(() => {
    if (signature === previous.current) return;
    previous.current = signature;
    setPulse(true);
    const handle = window.setTimeout(() => setPulse(false), 2600);
    return () => clearTimeout(handle);
  }, [signature]);
  const energized = active || pulse;
  const metrics = [
    { name: "Strategies", value: data.strategies.length, url: "/library", Icon: Layers3 },
    { name: "Agents", value: agents.length, url: "/agents", Icon: OrbitIcon },
    {
      name: data.runs.length === 200 ? "Recent runs" : "Total runs",
      value: data.runs.length,
      url: "/runs",
      Icon: GitBranch,
    },
    { name: "Pass rate", value: rate, url: "/checks", Icon: CheckCircle2 },
  ];
  return (
    <>
      <section className={`hero${energized ? " energized" : ""}`}>
        <div className="hero-art">
          <Orbit active={energized} seed={data.runs.length} />
        </div>
        <div className="hero-content">
          <div className="eyebrow">
            <Radio size={15} /> {data.demo ? "Demo workspace" : data.workspace}
          </div>
          <h1>Collective memory</h1>
          <p>Explore what your agents have learned and the evidence behind each strategy.</p>
          <div className="actions">
            {action}
            <a className={action ? "btn" : "btn primary"} href="/library">
              Explore library <ArrowRight size={15} />
            </a>
          </div>
        </div>
        <dl className="metrics">
          {metrics.map(({ name, value, Icon, url }) => (
            <div key={name}>
              <dt>
                <Icon size={15} />
                {name}
              </dt>
              <dd key={value}>
                <a href={url}>{value}</a>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      {data.runs.length ? (
        <>
          <div className="charts">
            <Activity runs={data.runs} />
            <Contributors data={data} />
          </div>
          <section className="surface latest">
            <div className="section-head">
              <h2>Recent runs</h2>
              <a href="/runs">
                All runs <ArrowUpRight size={15} />
              </a>
            </div>
            {data.runs.slice(0, 5).map((r) => (
              <a key={r.id} href={link("overview", "run", r.id)} className="latest-row">
                <span className="person">
                  <Avatar name={r.agent} />
                  <span className="clip">{r.agent}</span>
                </span>
                <strong className="clip">{r.strategy.title}</strong>
                <Status status={r.status} />
                <Time iso={r.createdAt} />
                <ChevronRight size={15} />
              </a>
            ))}
          </section>
        </>
      ) : (
        <GettingStarted />
      )}
    </>
  );
}
