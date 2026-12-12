import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { join } from "node:path";

const MAX_BYTES = 1024 * 1024;
const MAX_MS = 5000;

// Only these messages may cross the operator/agent boundary. Native errors may include
// filesystem paths, query parameters or content from the response.
export class Unavailable extends Error {}

function checkSize(bytes: number) {
  if (bytes > MAX_BYTES) throw new Unavailable("The artifact exceeds the 1 MiB limit.");
}

export async function readFile(root: string, path: string, runId: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(runId)) throw new Unavailable("Invalid run ID.");
  const file = join(await realpath(root), path.replaceAll("{runId}", runId));
  if ((await realpath(file)) !== file) throw new Unavailable("The artifact cannot be a symlink.");
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Unavailable("A regular artifact file is required.");
    checkSize(stat.size);

    // Never read an unbounded stream, including when a producer is still writing.
    const bytes = new Uint8Array(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (offset !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs)
      throw new Unavailable(
        "The artifact changed during verification. Retry after writing finishes.",
      );
    return bytes.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

export async function readHttps(url: string) {
  const response = await fetch(url, {
    method: "GET",
    headers: { accept: "application/json", "cache-control": "no-cache" },
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(MAX_MS),
  });
  const reader = response.body?.getReader();
  try {
    if (!response.ok || response.redirected)
      throw new Unavailable(`The source returned HTTP ${response.status}. Check the endpoint.`);
    if (!reader) throw new Unavailable("The source returned no response body.");
    checkSize(Number(response.headers.get("content-length")));
    const bytes = new Uint8Array(MAX_BYTES);
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, offset);
      checkSize(offset + value.byteLength);
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    await reader?.cancel().catch(() => {});
  }
}
