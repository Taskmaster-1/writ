import { createApp } from "./app";
import { openLocal } from "./local";

const port = Number(process.env.PORT ?? 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT.");
const path = process.env.WRIT_CONFIG ?? "writ.config.json";
const memory = openLocal(path);
const server = Bun.serve({
  hostname: "127.0.0.1",
  port,
  maxRequestBodySize: 64 * 1024,
  fetch: createApp(memory, port, { path, publicUrl: process.env.WRIT_PUBLIC_URL }),
  error: () =>
    Response.json(
      { error: { code: "internal_error", message: "Request failed." } },
      { status: 500 },
    ),
});
console.log(`Writ listening on ${server.url}`);
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await server.stop();
  memory.close();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
