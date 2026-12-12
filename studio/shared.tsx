import {
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  CircleX,
  Copy,
  FileBraces,
  Fingerprint,
  Globe2,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Run } from "../src/types";
import { ago, link, type Page, timestamp } from "./model";

export function Mark() {
  return (
    <svg viewBox="0 0 42 32" width="42" height="32" aria-hidden="true">
      <path fill="currentColor" d="M.5 3h8.7l6.3 17L20 8l3.9 10.4-4.8 11.1h-8.5z" />
      <path fill="currentColor" d="M15 3h8.7L30 20 36 3h5.6l-10 26.5h-6.3z" />
    </svg>
  );
}

export function Brand() {
  return (
    <a href="/" className="brand" aria-label="Writ overview">
      <Mark />
      Writ
    </a>
  );
}

const motifs = ["sun", "flower", "prism", "cross", "rings", "grid", "cube", "wheel"] as const;

export function agentTint(key: string) {
  let hash = 0;
  for (const c of key) hash = (hash * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(hash ^ (hash >>> 1)) % motifs.length;
}

/** Geometric identicons are stable across snapshots, tabs and machines. */
export function Avatar({ name }: { name: string }) {
  const color = agentTint(name);
  const motif = motifs[color];
  return (
    <span className={`avatar tone-${color}`} title={name} aria-hidden="true">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        {motif === "grid" ? (
          [4, 12, 20].flatMap((x) =>
            [4, 12, 20].map((y) => (
              <rect key={x * 100 + y} x={x - 3} y={y - 3} width="6" height="6" rx="2" />
            )),
          )
        ) : motif === "cube" ? (
          <path d="M2 6.3 12 1l10 5.3L12 12ZM2 8l9 5v10L2 18ZM22 8l-9 5v10l9-5Z" />
        ) : motif === "rings" ? (
          <g fill="none" stroke="currentColor" strokeWidth="3.1">
            <circle cx="12" cy="12" r="9.6" />
            <circle cx="12" cy="12" r="4.6" />
          </g>
        ) : motif === "prism" ? (
          <path d="m12 0 5.1 6H6.9ZM6 7l6 15 6-15Zm-1.2 0 5.3 14L0 13ZM19.2 7l-5.3 14L24 13Z" />
        ) : (
          Array.from({ length: 12 }, (_, i) => i * 30).map((angle) => (
            <g key={angle} transform={`rotate(${angle} 12 12)`}>
              {motif === "flower" && !(angle % 60) ? (
                <ellipse cx="12" cy="6.6" rx="3.3" ry="5.6" />
              ) : null}
              {motif === "sun" ? <rect x="10.8" y=".4" width="2.4" height="11.8" rx="1" /> : null}
              {motif === "wheel" ? <path d="M12 0l4 .8-4 9.2Z" /> : null}
              {motif === "cross" && !(angle % 90) ? <path d="M8 1h8v7h-4v4H8z" /> : null}
            </g>
          ))
        )}
      </svg>
    </span>
  );
}

export function AgentGroup({ names }: { names: string[] }) {
  return (
    <span className="agents" title={names.join(", ")}>
      <span className="sr-only">{names.join(", ")}</span>
      {names.slice(0, 3).map((name) => (
        <Avatar name={name} key={name} />
      ))}
      {names.length > 3 && (
        <span className="extra" aria-hidden="true">
          +{names.length - 3}
        </span>
      )}
    </span>
  );
}

export function CheckIcon({ kind }: { kind?: string }) {
  const Icon = kind === "file-sha256" ? Fingerprint : kind === "https-json" ? Globe2 : FileBraces;
  return (
    <span className="check-icon">
      <Icon size={20} />
    </span>
  );
}

export function Status({ status }: { status: Run["status"] }) {
  const Icon = status === "passed" ? CheckCircle2 : status === "failed" ? CircleX : CircleDashed;
  return (
    <span className={`status ${status}`}>
      <Icon size={15} />
      {status}
    </span>
  );
}

export function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={timestamp(iso)}>
      {ago(iso)}
    </time>
  );
}

export function RunRow({ run, page, label }: { run: Run; page: Page; label: string }) {
  return (
    <a className="run-row" href={link(page, "run", run.id)}>
      <Status status={run.status} />
      <span className="clip">{label}</span>
      <Time iso={run.finishedAt ?? run.createdAt} />
      <ChevronRight className="row-arrow" size={16} />
    </a>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 2400);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  return (
    <button
      type="button"
      className="copy-btn"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setFeedback("Copied");
        } catch {
          setFeedback("Select text to copy");
        }
      }}
    >
      {feedback === "Copied" ? <Check size={14} /> : <Copy size={14} />}
      <span aria-live="polite">{feedback || label}</span>
    </button>
  );
}
