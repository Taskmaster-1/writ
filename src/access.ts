import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { hash, readConfig } from "./config";
import { identifier, parse } from "./inputs";

// Keep one digest per identity so revocation takes effect on the next request.
function keyFile(path: string, name: string) {
  return join(dirname(resolve(path)), ".writ", "keys", hash(name));
}
export function issue(path: string, name: string, readOnly: boolean) {
  readConfig(path);
  parse(identifier, name);
  const file = keyFile(path, name);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const token = `writ.${Buffer.from(name).toString("base64url")}.${randomBytes(32).toString("base64url")}`;
  try {
    writeFileSync(file, JSON.stringify({ digest: hash(token), readOnly }), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error("Key already exists. Revoke it before issuing a replacement.");
    throw error;
  }
  return token;
}
export function revoke(path: string, name: string) {
  parse(identifier, name);
  unlinkSync(keyFile(path, name));
  return { revoked: name };
}
export function authenticate(path: string, token: string) {
  const parts = /^writ\.([a-zA-Z0-9_-]{1,107})\.([a-zA-Z0-9_-]{43})$/.exec(token);
  if (!parts) return null;
  const name = Buffer.from(parts[1]!, "base64url").toString("utf8");
  if (!identifier.safeParse(name).success) return null;
  try {
    const key = JSON.parse(readFileSync(keyFile(path, name), "utf8"));
    if (
      typeof key.readOnly !== "boolean" ||
      typeof key.digest !== "string" ||
      !timingSafeEqual(Buffer.from(key.digest), Buffer.from(hash(token)))
    )
      return null;
    return { name, readOnly: key.readOnly as boolean };
  } catch {
    return null;
  }
}
