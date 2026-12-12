import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { example, readConfig } from "./config";
import { Memory } from "./memory";

export function init(path: string) {
  const root = dirname(resolve(path));
  mkdirSync(root, { recursive: true });
  writeFileSync(path, `${JSON.stringify(example, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  mkdirSync(join(root, "artifacts"), { recursive: true });
  return { config: resolve(path), workspace: example.workspace };
}

export function openLocal(path: string) {
  const config = readConfig(path);
  const root = dirname(resolve(path));
  const dir = join(root, ".writ");
  mkdirSync(dir, { mode: 0o700, recursive: true });
  return new Memory(config, { root, path: join(dir, "experience.sqlite") });
}
