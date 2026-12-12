import { expect, test } from "bun:test";
import { grade } from "./grade";
import type { Problem } from "./tasks";

const sample: Problem = {
  get prompt(): string {
    throw new Error("The grader may only read fixtures.");
  },
  get reference(): string {
    throw new Error("Reference SQL must stay outside the grader.");
  },
  fixtures: [
    {
      tables: [{ name: "events", columns: ["n"], rows: [[3], [1], [1]] }],
      expected: [[1], [1], [3]],
    },
    {
      tables: [{ name: "events", columns: ["n"], rows: [[null], [2]] }],
      expected: [[null], [2]],
    },
  ],
};

test("checks ordered rows across fresh databases without showing data or reading references", async () => {
  const result = await grade(sample, "SELECT n * 1.0 AS renamed FROM events ORDER BY n;");
  expect(result).toEqual({
    passed: true,
    failure: null,
    fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  for (const sql of [
    "SELECT n FROM events ORDER BY n DESC",
    "SELECT DISTINCT n FROM events ORDER BY n",
    "SELECT CAST(n AS TEXT) FROM events ORDER BY n",
    "SELECT n, NULL FROM events ORDER BY n",
    "SELECT n FROM events WHERE n IS NOT NULL ORDER BY n",
  ]) {
    expect((await grade(sample, sql)).failure).toBe("wrong_result");
  }
});

test("quotes identifiers and binds fixture cells without type affinity", async () => {
  const problem: Problem = {
    prompt: "",
    reference: "",
    fixtures: [
      {
        tables: [{ name: "order", columns: ['un"its', "select"], rows: [["04", "O'Reilly"]] }],
        expected: [["text", "04", "O'Reilly"]],
      },
    ],
  };
  const answer = await grade(problem, 'SELECT typeof("un""its"), * FROM "order"');
  expect(answer.passed).toBe(true);
  const mismatch = await grade(problem, 'SELECT * FROM "order"');
  expect(mismatch.failure).toBe("wrong_result");
  expect(JSON.stringify(mismatch)).not.toContain("O'Reilly");
});

test("allows bounded recursive CTEs, date functions and analytics windows", async () => {
  const problem: Problem = {
    prompt: "",
    reference: "",
    fixtures: [
      {
        tables: [],
        expected: [
          ["2026-01", 1],
          ["2026-02", 3],
        ],
      },
    ],
  };
  const answer = await grade(
    problem,
    `/* calendar */
    -- inclusive range
    WITH RECURSIVE months(d,n) AS (
      VALUES('2026-01-01', 1)
      UNION ALL SELECT date(d,'+1 month'), n+1 FROM months WHERE n<2
    ) SELECT strftime('%Y-%m',d), sum(n) OVER (ORDER BY d) FROM months ORDER BY d`,
  );
  expect(answer.passed).toBe(true);
});

test("fingerprints group equivalent failures by result and fixture", async () => {
  const wrong = await grade(sample, "SELECT 1");
  const same = await grade(sample, "SELECT 1.0 AS alternative");
  const different = await grade(sample, "SELECT 2");
  expect(wrong.fingerprint).toEqual(same.fingerprint);
  expect(wrong.fingerprint).not.toEqual(different.fingerprint);
  // The same wrong value on different fixtures counts as a different mistake.
  const one = { ...sample.fixtures[0]!, expected: [[1]] };
  const two = { ...sample.fixtures[1]!, expected: [[2]] };
  const a = await grade({ prompt: "", reference: "", fixtures: [one, two] }, "SELECT 1");
  const b = await grade({ prompt: "", reference: "", fixtures: [two, one] }, "SELECT 1");
  expect(a.fingerprint).not.toEqual(b.fingerprint);
});

test("rejects writes, introspection, extensions, random numbers and multiple statements", async () => {
  for (const sql of [
    "CREATE TABLE foo(bar)",
    "WITH c AS (SELECT 1) DELETE FROM events",
    "PRAGMA table_info(events)",
    "EXPLAIN SELECT 1",
    "ATTACH DATABASE ':memory:' AS other",
    "SELECT name FROM sqlite_schema",
    "SELECT count(*) FROM sqlite_master",
    "SELECT sqlite_version()",
    "SELECT random()",
    "SELECT load_extension(NULL)",
  ]) {
    expect((await grade(sample, sql)).failure).toBe("disallowed_sql");
  }
  for (const sql of ["", "SELECT (", "SELECT 1; SELECT 2;", "SELECT ?1", "SELECT 1\0"]) {
    expect((await grade(sample, sql)).failure).toBe("invalid_sql");
  }
});

test("bounds VM steps, row count, value sizes and SQL length", async () => {
  const infinite = "WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM nums)";
  for (const sql of [
    `${infinite} SELECT sum(n) FROM nums`,
    `${infinite} SELECT n FROM nums`,
    // Some SQLite builds return NULL for an oversized printf width.
    `WITH part(s) AS (SELECT '${"x".repeat(18_000)}') SELECT s||s||s||s FROM part`,
    "SELECT 1".padEnd(40_000),
  ]) {
    expect((await grade(sample, sql)).failure).toBe("resource_limit");
  }
});

test("bad fixture setup aborts the benchmark", async () => {
  const invalid = { prompt: "", reference: "", fixtures: [] };
  await expect(grade(invalid, "SELECT 1")).rejects.toThrow("SQLite grader failed");
});
