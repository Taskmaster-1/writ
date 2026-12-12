import { WritError } from "../types";

/** Enforce the cap while streaming, even when the sender omits Content-Length. */
export async function readJson(request: Request) {
  const mime = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (mime !== "application/json")
    throw new WritError("unsupported_media_type", "Expected application/json.", 415);
  const maxBytes = 64 * 1024;
  if (Number(request.headers.get("content-length")) > maxBytes) {
    throw new WritError("body_too_large", "Body exceeds 64 KiB.", 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new WritError("invalid_json", "Expected a JSON body.", 400);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let body = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new WritError("body_too_large", "Body exceeds 64 KiB.", 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof WritError) throw error;
    throw new WritError("invalid_json", "Invalid JSON body.", 400);
  } finally {
    reader.releaseLock();
  }
}
