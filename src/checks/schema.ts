import { z } from "zod";

// Paths have no expression language. Only individual own properties are inspected.
const field = z
  .string()
  .max(256)
  .refine((key) => key === "" || key.split(".").every(Boolean));
// Exact identifiers beyond the safe integer range must be encoded as strings.
const number = z.number().refine((n) => !Number.isInteger(n) || Number.isSafeInteger(n));
const assertion = z.union([
  z.strictObject({
    path: field,
    equals: z.union([z.string().max(2048), number, z.boolean(), z.null()]),
  }),
  z.strictObject({
    path: field,
    type: z.enum(["object", "array", "string", "number", "boolean", "null"]),
  }),
]);
const assertions = z.array(assertion).min(1).max(32);
const path = z
  .string()
  .min(1)
  .max(1024)
  .refine((value) => {
    const parts = value.split("/");
    return (
      !value.includes("\0") &&
      !value.includes("\\") &&
      !value.includes(":") &&
      !parts.includes("..") &&
      !parts.includes("") &&
      parts.at(-1) !== "." &&
      !/[{}]/.test(value.replaceAll("{runId}", ""))
    );
  }, "Use a relative artifact path. The only supported substitution is {runId}.");
const url = z
  .string()
  .max(2048)
  .refine((value) => {
    if (!value.startsWith("https://") || /[\\{}#\s]/.test(value) || !URL.canParse(value))
      return false;
    const parsed = new URL(value);
    return !parsed.username && !parsed.password;
  }, "Use a fixed HTTPS URL without credentials or fragments.");

export const checkSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("file-sha256"),
    path,
    sha256: z.string().regex(/^[a-f\d]{64}$/i),
  }),
  z.strictObject({ kind: z.literal("file-json"), path, assertions }),
  z.strictObject({ kind: z.literal("https-json"), url, assertions }),
]);

export type Check = z.infer<typeof checkSchema>;
export type Assertions = z.infer<typeof assertions>;
