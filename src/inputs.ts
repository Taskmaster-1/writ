import { z } from "zod";
import { WritError } from "./types";

export const label = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u);
export const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/);
const goal = identifier;
const context = label(100).optional();
const id = z.uuid();
export const inputs = {
  goals: z.strictObject({}),
  recall: z.strictObject({ goal, context, limit: z.number().int().min(1).max(20).optional() }),
  start: z.strictObject({
    goal,
    context,
    requestId: identifier,
    strategy: z.strictObject({
      title: label(120),
      steps: z.array(label(500)).min(1).max(12),
    }),
  }),
  reuse: z.strictObject({ proofId: id, requestId: identifier }),
  verify: z.strictObject({ id }),
  inspect: z.strictObject({ id }),
  fail: z.strictObject({ id, lesson: label(500) }),
  snapshot: z.strictObject({}),
};

export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new WritError(
      "invalid_input",
      `Invalid ${issue?.path.join(".") || "request"}: ${issue?.code === "unrecognized_keys" ? "Unexpected fields." : issue?.message}`,
      400,
    );
  }
  return result.data;
}
