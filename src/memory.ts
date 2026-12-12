import { verifyCheck } from "./checks";
import { type Config, configSchema, hash, publicGoal } from "./config";
import { identifier, inputs, parse } from "./inputs";
import { Ledger } from "./ledger";
import { type AgentAPI, type Run, type StrategyInput, WritError } from "./types";

interface Options {
  root: string;
  path?: string;
  demo?: boolean;
  now?: () => Date;
}

export class Memory {
  private readonly config: Config;
  private readonly ledger: Ledger;
  private readonly catalog;
  private readonly now: () => Date;

  constructor(
    config: Config,
    private readonly options: Options,
  ) {
    this.config = parse(configSchema, config);
    this.catalog = this.config.goals.map(publicGoal);
    this.ledger = new Ledger(
      options.path ?? ":memory:",
      this.config.workspace,
      this.catalog.map((g) => g.revision),
    );
    this.now = options.now ?? (() => new Date());
  }

  private goal(id: string) {
    const index = this.catalog.findIndex((g) => g.id === id);
    if (index === -1)
      throw new WritError("goal_missing", "Unknown goal. List the registered goals first.", 404);
    return { goal: this.catalog[index]!, check: this.config.goals[index]!.check };
  }

  private owned(agent: string, id: string) {
    const { run, revision } = this.ledger.get(id);
    if (run.agent !== agent)
      throw new WritError("wrong_agent", "Only the initiating agent can finish this run.", 403);
    const current = this.goal(run.goal);
    if (current.goal.revision !== revision)
      throw new WritError("goal_changed", "The goal changed. Start a fresh run.", 409);
    return { run, check: current.check };
  }

  agent(name: string): AgentAPI {
    const agent = parse(identifier, name);
    const begin = (
      id: string,
      context: string,
      strategy: StrategyInput,
      requestId: string,
      source: Run["source"],
    ) => {
      const { goal } = this.goal(id);
      const strategyId = hash([goal.revision, context, strategy]);
      const run: Run = {
        id: crypto.randomUUID(),
        agent,
        goal: id,
        context,
        strategy,
        strategyId,
        source,
        status: "running",
        createdAt: this.now().toISOString(),
        finishedAt: null,
        evidence: null,
        lesson: null,
      };
      return this.ledger.start(run, goal.revision, requestId);
    };
    return {
      goals: async (data) => {
        parse(inputs.goals, data);
        return structuredClone(this.catalog);
      },
      recall: async (data) => {
        const { goal: id, context = "default", limit = 5 } = parse(inputs.recall, data);
        const { goal } = this.goal(id);
        const scope = { revision: goal.revision, context };
        return {
          goal: { ...goal },
          context,
          strategies: this.ledger.strategies(scope).slice(0, limit),
          lessons: this.ledger.lessons(goal.revision, context),
        };
      },
      start: async (data) => {
        const { goal: id, context = "default", strategy, requestId } = parse(inputs.start, data);
        return begin(id, context, strategy, requestId, null);
      },
      reuse: async (data) => {
        const { proofId, requestId } = parse(inputs.reuse, data);
        const { run, revision } = this.ledger.get(proofId);
        if (run.status !== "passed")
          throw new WritError("unverified_source", "Choose a passing run from recall.", 409);
        if (this.goal(run.goal).goal.revision !== revision)
          throw new WritError(
            "goal_changed",
            "The source is for an earlier goal. Recall a current plan.",
            409,
          );
        return begin(run.goal, run.context, run.strategy, requestId, {
          id: run.id,
          agent: run.agent,
        });
      },
      verify: async (data) => {
        const { id } = parse(inputs.verify, data);
        const { run, check } = this.owned(agent, id);
        if (run.status !== "running") return run;
        const evidence = await verifyCheck(check, { root: this.options.root, runId: id });
        return this.ledger.record(id, this.now().toISOString(), evidence, null);
      },
      fail: async (data) => {
        const { id, lesson } = parse(inputs.fail, data);
        const { run } = this.owned(agent, id);
        if (run.status !== "running") return run;
        return this.ledger.record(id, this.now().toISOString(), null, lesson);
      },
      inspect: async (data) => this.ledger.get(parse(inputs.inspect, data).id).run,
      snapshot: async (data) => {
        parse(inputs.snapshot, data);
        return {
          workspace: this.config.workspace,
          demo: this.options.demo ?? false,
          goals: structuredClone(this.catalog),
          runs: this.ledger.recent(),
          strategies: this.ledger.strategies(),
        };
      },
    };
  }

  close() {
    this.ledger.close();
  }
}
