import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { checkSchema } from "./checks";
import { identifier, label, parse } from "./inputs";
import type { Goal } from "./types";

const goalSchema = z.strictObject({
  id: identifier,
  title: label(120),
  description: label(1000),
  check: checkSchema,
});
export const configSchema = z.strictObject({
  workspace: label(100),
  goals: z
    .array(goalSchema)
    .min(1)
    .max(100)
    .refine((list) => new Set(list.map((g) => g.id)).size === list.length, "Duplicate goal id"),
});
export type Config = z.infer<typeof configSchema>;

export function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function publicGoal(spec: Config["goals"][number]): Goal {
  const { id, title, description, check } = spec;
  return { id, title, description, kind: check.kind, revision: hash(spec) };
}

export function readConfig(path: string): Config {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error("Cannot read workspace JSON. Run bun run writ init or set WRIT_CONFIG.");
  }
  return parse(configSchema, json);
}

export const example: Config = {
  workspace: "Field notes",
  goals: [
    {
      id: "export",
      title: "Normalize a customer export",
      description:
        "Write artifacts/{runId}.json with a customers array. For this fixture emit exactly two unique customers, lowercased and sorted by email, Ada then Lin.",
      check: {
        kind: "file-json",
        path: "artifacts/{runId}.json",
        assertions: [
          { path: "customers", type: "array" },
          { path: "customers.length", equals: 2 },
          { path: "customers.0.email", equals: "ada@example.org" },
          { path: "customers.1.email", equals: "lin@example.org" },
        ],
      },
    },
  ],
};
