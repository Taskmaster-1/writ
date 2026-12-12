import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { tasks } from "./tasks";

test("the benchmark keeps 20 distinct transfer pairs with independent fixtures", () => {
  expect(tasks).toHaveLength(20);
  expect(new Set(tasks.map((t) => t.id)).size).toBe(tasks.length);
  for (const { source, target } of tasks) {
    const names = source.fixtures[0]!.tables.map((t) => t.name);
    expect(target.fixtures[0]!.tables.some((t) => names.includes(t.name))).toBe(false);
    for (const problem of [source, target]) {
      const inputs = problem.fixtures.map((fixture) => JSON.stringify(fixture.tables));
      expect(new Set(inputs).size).toBe(inputs.length);
      expect(problem.fixtures.some((fixture) => fixture.expected.length > 0)).toBe(true);
    }
  }
});

for (const task of tasks) {
  describe(task.id, () => {
    for (const variant of ["source", "target"] as const) {
      const { fixtures, reference } = task[variant];
      test(`${variant} reference agrees with each hand-worked fixture`, () => {
        expect(fixtures.length).toBeGreaterThanOrEqual(3);
        for (const { tables, expected } of fixtures) {
          const db = new Database(":memory:");
          try {
            for (const { name, columns, rows } of tables) {
              db.run(`CREATE TABLE ${name} (${columns.join(",")})`);
              const values = columns.map(() => "?").join(",");
              const insert = db.prepare(`INSERT INTO ${name} VALUES (${values})`);
              for (const row of rows) {
                expect(row.length).toBe(columns.length);
                insert.run(...row);
              }
            }
            expect<unknown[][]>(db.query(reference).values()).toEqual(expected);
          } finally {
            db.close();
          }
        }
      });
    }
  });
}
