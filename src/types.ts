import type { Evidence } from "./checks";

export class WritError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface Goal {
  id: string;
  title: string;
  description: string;
  kind: string;
  revision: string;
}

export interface StrategyInput {
  title: string;
  steps: string[];
}

export interface Strategy extends StrategyInput {
  id: string;
  goal: string;
  context: string;
  passed: number;
  failed: number;
  agents: string[];
  proofId: string;
  score: number;
  lastUsed: string;
}

export interface Run {
  id: string;
  goal: string;
  context: string;
  agent: string;
  strategyId: string;
  source: { id: string; agent: string } | null;
  strategy: StrategyInput;
  status: "running" | "passed" | "failed";
  createdAt: string;
  finishedAt: string | null;
  lesson: string | null;
  evidence: Evidence | null;
}

export interface Recall {
  goal: Goal;
  context: string;
  strategies: Strategy[];
  lessons: { strategyId: string; lesson: string; runId: string }[];
}

export interface Snapshot {
  workspace: string;
  demo: boolean;
  goals: Goal[];
  runs: Run[];
  strategies: Strategy[];
}

export interface AgentAPI {
  goals(input: Record<string, never>): Promise<Goal[]>;
  recall(input: { goal: string; context?: string; limit?: number }): Promise<Recall>;
  start(input: {
    goal: string;
    context?: string;
    strategy: StrategyInput;
    requestId: string;
  }): Promise<Run>;
  reuse(input: { proofId: string; requestId: string }): Promise<Run>;
  verify(input: { id: string }): Promise<Run>;
  fail(input: { id: string; lesson: string }): Promise<Run>;
  inspect(input: { id: string }): Promise<Run>;
  snapshot(input: Record<string, never>): Promise<Snapshot>;
}
