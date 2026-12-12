import {
  ArrowDownWideNarrow,
  ArrowUpRight,
  ChevronRight,
  ChevronsUpDown,
  CircleOff,
  Filter,
  Search,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Run, Snapshot, Strategy } from "../src/types";
import { GettingStarted } from "./flow";
import { link, matches, mechanisms, percent, rank } from "./model";
import { AgentGroup, Avatar, CheckIcon, Status, Time } from "./shared";

interface BrowserProps {
  data: Snapshot;
}

function SearchBar({
  value,
  onChange,
  name,
}: {
  value: string;
  onChange: (next: string) => void;
  name: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (
        event.key !== "/" ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        document.querySelector("dialog[open]") ||
        (event.target instanceof HTMLElement &&
          event.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      event.preventDefault();
      input.current?.focus();
    }
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, []);
  return (
    <label className="search">
      <Search size={16} />
      <input
        type="search"
        aria-label={`Search ${name}`}
        ref={input}
        value={value}
        placeholder={`Search ${name}`}
        onChange={(event) => onChange(event.target.value)}
      />
      {!value && <kbd>/</kbd>}
    </label>
  );
}

function DropDown({
  value,
  onChange,
  label,
  options,
  sort,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  options: Record<string, string>;
  sort?: boolean;
}) {
  const Icon = sort ? ArrowDownWideNarrow : Filter;
  return (
    <label className="select">
      <Icon size={16} />
      {options[value]}
      <ChevronsUpDown size={14} />
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function Tools({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <div className="tools">
      <h2>
        {title}
        <span className="count" aria-live="polite">
          {count}
        </span>
      </h2>
      <div className="controls">{children}</div>
    </div>
  );
}
function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <CircleOff size={24} />
      <h3>{title}</h3>
      {children}
    </div>
  );
}
function NoMatches({ clear }: { clear: () => void }) {
  return (
    <Empty title="No matches">
      <button className="text-btn" type="button" onClick={clear}>
        Clear filters
      </button>
    </Empty>
  );
}

function History({ runs, strategy }: { runs: Run[]; strategy: Strategy }) {
  const latest = runs
    .filter((r) => r.strategyId === strategy.id && r.status !== "running")
    .slice(0, 12)
    .reverse();
  const { passed, failed } = strategy;
  const description = `${passed} passed, ${failed} failed. Recent outcomes, oldest first · ${latest.map((r) => r.status).join(", ") || "No recent runs"}`;
  return (
    <span className="history" title={description}>
      {percent(passed, passed + failed)}
      <span className="bars" aria-hidden="true">
        {latest.map((r) => (
          <i key={r.id} className={r.status} />
        ))}
      </span>
      <span className="sr-only">{description}</span>
    </span>
  );
}

export function Library({ data }: { data: Snapshot }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("top");
  const goals = new Map(data.goals.map((g) => [g.id, g]));
  const visible = data.strategies
    .filter((s) =>
      matches(
        query,
        s.title,
        s.context,
        s.goal,
        goals.get(s.goal)?.title ?? "",
        ...s.steps,
        ...s.agents,
      ),
    )
    .sort(rank(sort));
  if (!data.runs.length) return <GettingStarted />;
  if (!data.strategies.length)
    return (
      <Empty title="Waiting for the first verified run">
        <p>
          Connect an agent, choose a check and complete a run. Once the output passes, its strategy
          appears here.
        </p>
        <a className="text-btn" href="#checks">
          Explore checks <ArrowUpRight size={15} />
        </a>
      </Empty>
    );
  return (
    <>
      <Tools title="Strategies" count={visible.length}>
        <SearchBar value={query} onChange={setQuery} name="strategies" />
        <DropDown
          value={sort}
          onChange={setSort}
          sort
          label="Sort strategies"
          options={{
            top: "Top ranked",
            recent: "Last used",
            runs: "Most runs",
          }}
        />
      </Tools>
      {visible.length ? (
        <div className="table strategies">
          <div className="grid labels" aria-hidden="true">
            <span>Strategy</span>
            <span>Agents</span>
            <span>Runs</span>
            <span>Pass rate</span>
            <span>Last used</span>
          </div>
          {visible.map((s) => {
            const goal = goals.get(s.goal);
            const total = s.passed + s.failed;
            return (
              <a key={s.id} href={link("library", "strategy", s.id)} className="grid row">
                <span className="subject">
                  <CheckIcon kind={goal?.kind} />
                  <span className="clip">
                    <strong className="clip">{s.title}</strong>
                    <span className="subtitle clip">
                      {goal?.title ?? s.goal}
                      {s.context !== "default" && <> · {s.context}</>}
                    </span>
                  </span>
                </span>
                <AgentGroup names={s.agents} />
                <span className="total">
                  <span className="sr-only">Completed runs </span>
                  {total}
                  <span className="mobile-label" aria-hidden="true">
                    {" "}
                    {total === 1 ? "run" : "runs"}
                  </span>
                </span>
                <History runs={data.runs} strategy={s} />
                <Time iso={s.lastUsed} />
                <ChevronRight size={16} className="row-arrow" />
              </a>
            );
          })}
        </div>
      ) : (
        <NoMatches clear={() => setQuery("")} />
      )}
    </>
  );
}

export function Runs({
  data,
  agent,
  clearAgent,
}: BrowserProps & { agent: string; clearAgent: () => void }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const goals = new Map(data.goals.map((g) => [g.id, g.title]));
  const visible = data.runs.filter(
    (r) =>
      (!agent || r.agent === agent) &&
      (status === "all" || r.status === status) &&
      matches(
        query,
        r.strategy.title,
        r.agent,
        r.id,
        r.goal,
        r.context,
        goals.get(r.goal) ?? "",
        r.lesson ?? "",
      ),
  );
  if (!data.runs.length)
    return (
      <Empty title="No runs yet">
        <p>New attempts will appear here as agents start them.</p>
      </Empty>
    );
  return (
    <>
      <Tools title="Recent runs" count={visible.length}>
        <SearchBar value={query} onChange={setQuery} name="runs" />
        <DropDown
          label="Filter runs by status"
          value={status}
          onChange={setStatus}
          options={{ all: "All statuses", passed: "Passed", failed: "Failed", running: "Running" }}
        />
      </Tools>
      {agent && (
        <button
          type="button"
          className="tag"
          onClick={clearAgent}
          aria-label={`Remove ${agent} filter`}
        >
          <Avatar name={agent} />
          {agent}
          <X size={14} />
        </button>
      )}
      {visible.length ? (
        <div className="table runs">
          <div className="grid labels" aria-hidden="true">
            <span>Outcome</span>
            <span>Strategy</span>
            <span>Agent</span>
            <span>Started</span>
          </div>
          {visible.map((run) => (
            <a key={run.id} className="grid row" href={link("runs", "run", run.id)}>
              <Status status={run.status} />
              <span className="subject">
                <span className="clip">
                  <strong className="clip">{run.strategy.title}</strong>
                  <span className="subtitle clip">{goals.get(run.goal) ?? run.goal}</span>
                </span>
              </span>
              <span className="agent">
                <Avatar name={run.agent} />
                <span className="clip">{run.agent}</span>
              </span>
              <Time iso={run.createdAt} />
              <ChevronRight size={16} className="row-arrow" />
            </a>
          ))}
        </div>
      ) : (
        <NoMatches
          clear={() => {
            setQuery("");
            setStatus("all");
            clearAgent();
          }}
        />
      )}
    </>
  );
}

export function Checks({ data }: BrowserProps) {
  const [query, setQuery] = useState("");
  const visible = data.goals.filter((g) =>
    matches(query, g.title, g.id, g.description, g.kind, mechanisms[g.kind] ?? ""),
  );
  return (
    <>
      <Tools title="Registered checks" count={visible.length}>
        <SearchBar value={query} onChange={setQuery} name="checks" />
      </Tools>
      {visible.length ? (
        <div className="check-grid">
          {visible.map((g) => {
            const count = data.strategies.filter((s) => s.goal === g.id).length;
            return (
              <a key={g.id} className="check-card" href={link("checks", "goal", g.id)}>
                <div className="check-heading">
                  <CheckIcon kind={g.kind} />
                  {mechanisms[g.kind] ?? g.kind}
                  <ArrowUpRight size={18} />
                </div>
                <h3>{g.title}</h3>
                <p>{g.description}</p>
                <div className="check-stats">
                  {count} verified {count === 1 ? "strategy" : "strategies"}
                </div>
              </a>
            );
          })}
        </div>
      ) : (
        <NoMatches clear={() => setQuery("")} />
      )}
    </>
  );
}
