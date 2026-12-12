import { openLocal } from "./local";
import { remoteApi, serveMcp } from "./transport";

const url = process.env.WRIT_URL;
if (url) {
  await serveMcp(remoteApi(url, process.env.WRIT_TOKEN ?? ""));
} else {
  if (process.env.WRIT_TOKEN) throw new Error("Set WRIT_URL to use a Writ token.");
  const memory = openLocal(process.env.WRIT_CONFIG ?? "writ.config.json");
  process.once("exit", () => memory.close());
  await serveMcp(memory.agent(process.env.WRIT_AGENT ?? "local"));
}
