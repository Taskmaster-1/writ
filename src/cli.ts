import { issue, revoke } from "./access";
import { demo } from "./demo";
import { inputs } from "./inputs";
import { init, openLocal } from "./local";
import { type AgentAPI, WritError } from "./types";

const help = `Writ • shared experience for agents

bun run writ init                      Create an example workspace
bun run writ demo                      Run two agents in a temporary workspace
bun run writ key NAME [--read-only]    Print a new bearer token once
bun run writ revoke NAME               Revoke a bearer token
bun run writ <operation> [JSON|-]      Print JSON, use - to read stdin
Operations: ${Object.keys(inputs).join(", ")}
WRIT_CONFIG defaults to writ.config.json. WRIT_AGENT defaults to local.`;

async function main() {
  const [op, arg] = Bun.argv.slice(2);
  const path = process.env.WRIT_CONFIG ?? "writ.config.json";
  if (!op || op === "--help" || op === "help") return help;
  if (op === "demo") return demo();
  if (op === "init") return init(path);
  if (op === "key") {
    if (!arg || Bun.argv.length > 5 || (Bun.argv[4] && Bun.argv[4] !== "--read-only"))
      throw new Error("Usage: key NAME [--read-only]");
    return issue(path, arg, Bun.argv[4] === "--read-only");
  }
  if (op === "revoke" && arg) return revoke(path, arg);
  if (!Object.hasOwn(inputs, op)) throw new Error("Unknown operation. Use --help.");
  const input = JSON.parse(arg === "-" ? await Bun.stdin.text() : (arg ?? "{}"));
  const memory = openLocal(path);
  try {
    const api = memory.agent(process.env.WRIT_AGENT ?? "local");
    return await api[op as keyof AgentAPI](input);
  } finally {
    memory.close();
  }
}

try {
  const output = await main();
  console.log(typeof output === "string" ? output : JSON.stringify(output, null, 2));
} catch (error) {
  const code = error instanceof WritError ? error.code : "command_error";
  const message =
    error instanceof SyntaxError
      ? "Expected valid JSON."
      : error instanceof Error
        ? error.message
        : "Command failed.";
  console.error(JSON.stringify({ error: { code, message } }));
  process.exitCode = 1;
}
