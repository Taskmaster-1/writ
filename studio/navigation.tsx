import {
  Activity,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Command,
  FlaskConical,
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeft,
  Plus,
  Search,
  Terminal,
  UsersRound,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Page, pages, pathFor } from "../src/pages";
import type { Snapshot } from "../src/types";
import { link, matches } from "./model";
import { Brand } from "./shared";

const destinations = [
  { key: "overview", Icon: LayoutDashboard },
  { key: "library", Icon: BookOpen },
  { key: "runs", Icon: Activity },
  { key: "agents", Icon: UsersRound },
  { key: "checks", Icon: CheckCircle2 },
  { key: "bench", Icon: BarChart3 },
  { key: "connect", Icon: Terminal },
] as const;

function Palette({ data, close }: { data: Snapshot; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => dialog.close();
  }, []);
  const items = [
    ...destinations.map(({ key }) => ({ name: pages[key], group: "Page", href: pathFor(key) })),
    ...data.strategies.map((s) => ({
      name: s.title,
      group: "Strategy",
      href: `/library${link("library", "strategy", s.id)}`,
    })),
    ...data.goals.map((g) => ({
      name: g.title,
      group: "Check",
      href: `/checks${link("checks", "goal", g.id)}`,
    })),
    ...Array.from(new Set(data.runs.map((r) => r.agent))).map((name) => ({
      name,
      group: "Agent",
      href: `/runs?agent=${encodeURIComponent(name)}`,
    })),
    ...data.runs.map((r) => ({
      name: `${r.agent} · ${r.strategy.title}`,
      group: "Run",
      href: `/runs${link("runs", "run", r.id)}`,
    })),
  ]
    .filter((i) => matches(query, i.name, i.group, i.href))
    .slice(0, 18);
  return (
    <dialog
      ref={ref}
      aria-label="Search workspace"
      className="palette"
      onCancel={close}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (items[0]) {
              window.location.assign(items[0].href);
              close();
            }
          }}
        >
          <Search size={19} />
          <input
            aria-label="Search workspace"
            value={query}
            placeholder="Search pages, strategies, agents, checks and runs"
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="icon-btn" aria-label="Close search" onClick={close}>
            <X size={17} />
          </button>
        </form>
        <div className="options">
          {items.length === 0 ? (
            <p>No matches</p>
          ) : (
            items.map((i) => (
              <a href={i.href} key={i.href} onClick={close}>
                <span className="clip">{i.name}</span>
                <small>{i.group}</small>
                <ChevronRight size={14} />
              </a>
            ))
          )}
        </div>
      </div>
    </dialog>
  );
}

export function Navigation({
  page,
  data,
  offline,
  signOut,
}: {
  page: Page;
  data: Snapshot;
  offline: boolean;
  signOut?: () => void;
}) {
  const [search, setSearch] = useState(false);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return sessionStorage.getItem("writ.compact") === "true";
    } catch {
      return false;
    }
  });
  function toggle() {
    setCollapsed(!collapsed);
    try {
      if (collapsed) sessionStorage.removeItem("writ.compact");
      else sessionStorage.setItem("writ.compact", "true");
    } catch {
      /* Allow layout changes when browser storage is disabled. */
    }
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
      if (
        e.key.toLowerCase() === "k" &&
        (e.metaKey || e.ctrlKey) &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        setOpen(false);
        setSearch(true);
      }
    }
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, []);
  const nav = (i: number, j: number) =>
    destinations.slice(i, j).map(({ key, Icon }) => (
      <a
        key={key}
        href={pathFor(key)}
        aria-current={page === key ? "page" : undefined}
        title={pages[key]}
        aria-label={pages[key]}
      >
        <Icon size={18} />
        <span>{pages[key]}</span>
        {key === "library" && <small>{data.strategies.length}</small>}
      </a>
    ));
  return (
    <>
      {open && (
        <button
          type="button"
          className="veil"
          onClick={() => setOpen(false)}
          aria-label="Dismiss navigation"
        />
      )}
      <aside className={`rail${open ? " opened" : ""}${collapsed ? " compact" : ""}`}>
        <div className="rail-brand">
          <Brand />
          <button
            type="button"
            className="icon-btn mobile"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          >
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Workspace">
          <p>Workspace</p>
          {nav(0, 5)}
          <p>Developer</p>
          {nav(5, 7)}
        </nav>
        <div className="rail-bottom">
          <a
            className="source-link"
            href="https://github.com/Taskmaster-1/writ"
            target="_blank"
            rel="noreferrer"
            title="GitHub repository"
          >
            <FolderGit2 size={17} />
            <span>GitHub</span>
            <ArrowUpRight size={14} />
          </a>
          <div className="identity">
            <span className="workspace-icon">
              {data.demo ? <FlaskConical size={17} /> : <Boxes size={17} />}
            </span>
            <div>
              <strong className="clip">{data.workspace}</strong>
              <small>{data.demo ? "Sample data" : "Private workspace"}</small>
            </div>
            {signOut && (
              <button
                className="icon-btn"
                onClick={signOut}
                type="button"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={16} />
              </button>
            )}
          </div>
        </div>
      </aside>
      <header className="masthead">
        <button
          type="button"
          aria-label="Open navigation"
          aria-expanded={open}
          className="icon-btn mobile"
          onClick={() => setOpen(true)}
        >
          <Menu size={20} />
        </button>
        <button
          type="button"
          aria-label="Toggle sidebar"
          className="icon-btn desktop"
          onClick={toggle}
          aria-expanded={!collapsed}
        >
          <PanelLeft size={17} />
        </button>
        <span className="vline" />
        <strong className="trail">{pages[page]}</strong>
        <span className="spacer" />
        <span className={`live${offline ? " offline" : ""}`} title="Updates every 8 seconds">
          <i />
          {offline ? "Offline" : "Live"}
        </span>
        <button
          type="button"
          className="quick"
          aria-label="Search workspace"
          onClick={() => setSearch(true)}
        >
          <Search size={15} />
          <span>Search</span>
          <kbd>
            <Command size={11} /> K
          </kbd>
        </button>
        <a className="btn connect" href="/connect" aria-label="Connect agent">
          <Plus size={16} />
          <span>Connect agent</span>
        </a>
      </header>
      {search && <Palette data={data} close={() => setSearch(false)} />}
    </>
  );
}
