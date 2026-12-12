import { ArrowUpRight, BookCheck, CircleCheck, ListChecks, UsersRound } from "lucide-react";
import type { Snapshot } from "../src/types";
import { link, overview } from "./model";
import { Avatar } from "./shared";

/** Isometric stack in the middle of the live feed. The linework scales separately. */
function Stack() {
  return (
    <svg className="ledger" viewBox="0 0 200 164" aria-hidden="true">
      <defs>
        <linearGradient id="sides" x2="0.9" y2="0.4">
          <stop stopColor="#849fff" />
          <stop offset="0.53" stopColor="#b7ccff" />
          <stop offset="1" stopColor="#617fe2" />
        </linearGradient>
        <linearGradient id="surface" x2="1" y2="1">
          <stop stopColor="#7197ff" />
          <stop offset=".55" stopColor="#4069ff" />
          <stop offset="1" stopColor="#2846c1" />
        </linearGradient>
        <path
          id="sheet"
          d="M35 55 91 26Q100 21 109 26L165 55Q174 60 165 65L109 94Q100 99 91 94L35 65Q26 60 35 55Z"
        />
        <path id="edge" d="M30.5 60v6q0 3 4.5 5l56 29q9 5 18 0l56-29q4.5-2 4.5-5v-6L100 91Z" />
      </defs>
      <g fill="none" stroke="#7294e9" strokeWidth="1" opacity=".5">
        <use href="#sheet" transform="translate(-34 28) scale(1.34)" strokeDasharray="2 6" />
        <use href="#sheet" transform="translate(-14 40) scale(1.14)" />
      </g>
      <g className="sheets">
        {[39, 26, 13].map((dy) => (
          <g key={dy} transform={`translate(0 ${dy})`}>
            <use href="#edge" fill="url(#sides)" stroke="#819cf7" />
            <use href="#sheet" fill="#f4f8ff" stroke="#9cb9ff" />
            <path
              d="m42 70 12 6M58 78l3 1.5"
              fill="none"
              stroke="white"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>
        ))}
        <g className="ledger-cover">
          <use href="#edge" fill="#203fd6" stroke="#2445d6" />
          <use href="#sheet" fill="url(#surface)" stroke="#375ffa" />
          <use
            href="#sheet"
            transform="translate(7 4.2) scale(.93)"
            fill="none"
            stroke="white"
            strokeOpacity=".26"
          />
          <g transform="matrix(1.38 -.72 1.38 .72 50 62)">
            <path
              fill="#fff"
              d="M.5 3h8.7l6.3 17L20 8l3.9 10.4-4.8 11.1h-8.5zM15 3h8.7L30 20 36 3h5.6l-10 26.5h-6.3z"
            />
          </g>
        </g>
      </g>
    </svg>
  );
}

// Each column and the SVG use the same center lines in a 1000 × 200 coordinate system.
function positions(count: number, spacing: number) {
  return Array.from({ length: count }, (_, i) => 100 + (i - (count - 1) / 2) * spacing);
}
function Tracks({ from, to }: { from: number[]; to: number[] }) {
  const paths = [
    ...from.map((y) => `M195 ${y} C310 ${y} 295 100 440 100`),
    ...to.map((y) => `M440 100 C565 100 540 ${y} 665 ${y}`),
  ];
  return (
    <svg viewBox="0 0 1000 200" preserveAspectRatio="none" className="tracks" aria-hidden="true">
      {paths.map((d, i) => (
        <g key={d} className={i < from.length ? "inbound" : "outbound"}>
          <path
            d={d}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
          <circle className="packet" r="3.4" fill="#486efa">
            <animateMotion
              path={d}
              dur="3.4s"
              begin={`-${(i * 1.6) % 3.4}s`}
              repeatCount="indefinite"
            />
          </circle>
        </g>
      ))}
    </svg>
  );
}

export function Overview({
  data,
  active,
  onAgent,
}: {
  data: Snapshot;
  active: boolean;
  onAgent: (agent: string) => void;
}) {
  const { agents, rate, passes } = overview(data);
  const recent = agents.slice(0, 4);
  const from = positions(recent.length, 47);
  const to = positions(passes.length, 56);
  const windowed = data.runs.length >= 200;
  const metrics = [
    { value: data.strategies.length, label: "Verified strategies", icon: BookCheck },
    { value: agents.length, label: "Agents", icon: UsersRound },
    { value: data.runs.length, label: windowed ? "Recent runs" : "Total runs", icon: ListChecks },
    { value: rate, label: "Pass rate", icon: CircleCheck },
  ];

  return (
    <section className={`overview${active ? " playing" : ""}`} aria-label="Workspace overview">
      <dl className="metrics">
        {metrics.map(({ value, label, icon: Icon }) => (
          <div key={label}>
            <dt>
              <Icon size={15} />
              {label}
            </dt>
            <dd key={value}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="network">
        <div className="map">
          <Tracks from={from} to={to} />
          <Stack />
          {recent.map((agent, i) => (
            <button
              key={agent}
              className="node agent-node"
              type="button"
              style={{ top: `${from[i]! / 2}%` }}
              title={`Show runs by ${agent}`}
              onClick={() => onAgent(agent)}
            >
              <Avatar name={agent} />
              <span className="clip">{agent}</span>
            </button>
          ))}
          {passes.map((run, i) => {
            const goal = data.goals.find((g) => g.id === run.goal)?.title ?? run.goal;
            return (
              <a
                key={run.id}
                className="node pass-node"
                href={link("library", "run", run.id)}
                style={{ top: `${to[i]! / 2}%` }}
                title={`View latest verified run · ${goal}`}
              >
                <CircleCheck size={16} />
                <span className="clip">{goal}</span>
                <ArrowUpRight size={14} />
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function GettingStarted() {
  return (
    <section className="overview welcome">
      <div className="intro">
        <h2>Waiting for the first verified run</h2>
        <p>
          Choose a check, then ask a connected agent to start a run. Once the output passes, the
          next agent can retrieve those steps.
        </p>
        <div>
          <a className="btn primary" href="#checks">
            Explore checks <ArrowUpRight size={15} />
          </a>
          <a className="text-btn" href="#library/connect">
            Connect an agent
          </a>
        </div>
      </div>
      <div className="network" aria-hidden="true">
        <div className="map">
          <Tracks from={[100]} to={[100]} />
          <Stack />
          <span className="node agent-node">
            <UsersRound size={16} />
            <span className="clip">Agent</span>
          </span>
          <span className="node pass-node">
            <CircleCheck size={16} />
            <span>Verified outcome</span>
          </span>
        </div>
      </div>
    </section>
  );
}
