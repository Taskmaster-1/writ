import type { Strategy, StrategyInput } from "./types";

export interface Observation {
  id: string;
  goal: string;
  context: string;
  proofId: string | null;
  recipe: string;
  agent: string;
  passed: number;
  failed: number;
  lastUsed: string;
}

// Wilson lower bound (z=1.96). Limit one identity's influence without hiding its raw counts.
function score(wins: number, n: number) {
  const z = 1.96;
  const p = wins / n;
  return (
    (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) /
    (1 + (z * z) / n)
  );
}

export function rank(rows: Observation[]): Strategy[] {
  const groups = new Map<string, { value: Strategy; wins: number; n: number }>();
  for (const row of rows) {
    let group = groups.get(row.id);
    if (!group) {
      const recipe: StrategyInput = JSON.parse(row.recipe);
      group = {
        value: {
          ...recipe,
          id: row.id,
          goal: row.goal,
          context: row.context,
          passed: 0,
          failed: 0,
          agents: [],
          proofId: "",
          score: 0,
          lastUsed: row.lastUsed,
        },
        wins: 0,
        n: 0,
      };
      groups.set(row.id, group);
    }
    const { value } = group;
    value.passed += row.passed;
    value.failed += row.failed;
    if (row.proofId) {
      value.agents.push(row.agent);
      if (!value.proofId || row.proofId < value.proofId) value.proofId = row.proofId;
    }
    if (row.lastUsed > value.lastUsed) value.lastUsed = row.lastUsed;
    const total = row.passed + row.failed;
    const weight = Math.min(3, total);
    group.n += weight;
    group.wins += weight * (row.passed / total);
  }
  return Array.from(groups.values())
    .filter((g) => g.value.passed > 0)
    .map(({ value, wins, n }) => ({ ...value, agents: value.agents.sort(), score: score(wins, n) }))
    .sort(
      (a, b) =>
        b.score - a.score || b.lastUsed.localeCompare(a.lastUsed) || a.id.localeCompare(b.id),
    );
}
