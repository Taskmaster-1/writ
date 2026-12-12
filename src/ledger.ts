import { Database } from "bun:sqlite";
import type { Evidence } from "./checks";
import { type Observation, rank } from "./rank";
import { type Run, WritError } from "./types";

interface Stored extends Omit<Run, "evidence" | "strategy" | "source"> {
  sourceId: string | null;
  sourceAgent: string | null;
  recipe: string;
  evidence: string | null;
  revision: string;
}

function decode({ recipe, evidence, ...row }: Stored) {
  const { revision, sourceId, sourceAgent, ...fields } = row;
  const run: Run = {
    ...fields,
    source: sourceId && sourceAgent ? { id: sourceId, agent: sourceAgent } : null,
    strategy: JSON.parse(recipe),
    evidence: evidence ? JSON.parse(evidence) : null,
  };
  return { run, revision };
}

const fields = `id,goal,revision,context,agent,strategyId,recipe,status,createdAt,finishedAt,lesson,evidence,
  sourceId,(SELECT parent.agent FROM attempts parent WHERE parent.id=attempts.sourceId) sourceAgent`;

// A single durable row per attempt. The only terminal transition is conditional on status.
export class Ledger {
  private db: Database;
  constructor(path: string, workspace: string, revisions: string[]) {
    const db = new Database(path, { create: true, strict: true });
    this.db = db;
    try {
      db.exec(`
 PRAGMA busy_timeout = 5000;
 PRAGMA journal_mode = WAL;
 CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK (id=1), name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY, goal TEXT NOT NULL, revision TEXT NOT NULL, context TEXT NOT NULL,
  agent TEXT NOT NULL, requestId TEXT NOT NULL, strategyId TEXT NOT NULL, recipe TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running','passed','failed')),
  createdAt TEXT NOT NULL, finishedAt TEXT, lesson TEXT, evidence TEXT,
  sourceId TEXT REFERENCES attempts(id),
  UNIQUE(agent,requestId)
 );
 CREATE INDEX IF NOT EXISTS recall ON attempts(revision,context,strategyId,agent);
 CREATE INDEX IF NOT EXISTS recent ON attempts(createdAt DESC);
 CREATE TEMP TABLE active (rev TEXT PRIMARY KEY);`);
      db.run("INSERT OR IGNORE INTO workspace VALUES(1,?)", [workspace]);
      if (!db.query("SELECT 1 FROM workspace WHERE name=?").get(workspace)) {
        throw new WritError("wrong_workspace", "Use a separate database for each workspace.", 409);
      }
      // Upgrade workspaces created before the reuse operation. Concurrent openers
      // recheck inside a write transaction before changing the schema.
      const hasSource = () =>
        db.query("SELECT 1 FROM pragma_table_info('attempts') WHERE name='sourceId'").get();
      if (!hasSource())
        db.transaction(() => {
          if (!hasSource())
            db.exec("ALTER TABLE attempts ADD COLUMN sourceId TEXT REFERENCES attempts(id)");
        }).immediate();
      for (const rev of revisions) db.run("INSERT INTO active VALUES(?)", [rev]);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  start(run: Run, revision: string, requestId: string) {
    const { id, goal, context, agent, strategyId, strategy, createdAt } = run;
    this.db.run(
      `INSERT INTO attempts(id,goal,revision,context,agent,requestId,strategyId,recipe,status,createdAt,sourceId)
    VALUES(?,?,?,?,?,?,?,?,'running',?,?) ON CONFLICT(agent,requestId) DO NOTHING`,
      [
        id,
        goal,
        revision,
        context,
        agent,
        requestId,
        strategyId,
        JSON.stringify(strategy),
        createdAt,
        run.source?.id ?? null,
      ],
    );
    const row = this.db
      .query<Stored, [string, string]>(
        `SELECT ${fields} FROM attempts WHERE agent=? AND requestId=?`,
      )
      .get(agent, requestId);
    if (!row || row.strategyId !== strategyId || row.sourceId !== (run.source?.id ?? null))
      throw new WritError(
        "request_conflict",
        "This requestId is already bound to a different attempt.",
        409,
      );
    return decode(row).run;
  }

  get(id: string) {
    const row = this.db
      .query<Stored, [string]>(`SELECT ${fields} FROM attempts WHERE id=?`)
      .get(id);
    if (!row) throw new WritError("run_missing", "Unknown run.", 404);
    return decode(row);
  }

  record(id: string, when: string, evidence: Evidence | null, lesson: string | null) {
    const status = evidence?.status === "unavailable" ? "running" : (evidence?.status ?? "failed");
    this.db.run(
      "UPDATE attempts SET status=?, finishedAt=?, lesson=?, evidence=? WHERE id=? AND status='running'",
      [
        status,
        status === "running" ? null : when,
        lesson,
        evidence ? JSON.stringify(evidence) : null,
        id,
      ],
    );
    return this.get(id).run;
  }

  recent() {
    return this.db
      .query<Stored, []>(
        `SELECT ${fields} FROM attempts WHERE revision IN active ORDER BY createdAt DESC, rowid DESC LIMIT 200`,
      )
      .all()
      .map((row) => decode(row).run);
  }

  strategies(scope?: { revision: string; context: string }) {
    const rows = this.db
      .query<Observation, string[]>(`
  SELECT strategyId id, goal, context, recipe, agent, SUM(status='passed') passed,
    SUM(status='failed') failed, MIN(CASE WHEN status='passed' THEN attempts.id END) proofId, MAX(finishedAt) lastUsed FROM attempts
  WHERE status!='running' AND ${scope ? "revision=? AND context=?" : "revision IN active"}
  GROUP BY strategyId,agent`)
      .all(...(scope ? [scope.revision, scope.context] : []));
    return rank(rows);
  }

  lessons(revision: string, context: string) {
    return this.db
      .query<{ strategyId: string; lesson: string; runId: string }, [string, string]>(`
  SELECT strategyId,coalesce(lesson,json_extract(evidence,'$.summary')) lesson,id runId
  FROM attempts WHERE revision=? AND context=? AND status='failed'
  ORDER BY finishedAt DESC, rowid DESC LIMIT 5`)
      .all(revision, context);
  }

  close() {
    this.db.close();
  }
}
