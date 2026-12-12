import { join } from "node:path";
import { pageAt } from "./pages";

const assets = new Map([
  ["/assets/main.js", "assets/main.js"],
  ["/assets/main.css", "assets/main.css"],
]);

export function studio(request: Request) {
  const path = new URL(request.url).pathname;
  const name =
    (pageAt(path) ? "index.html" : assets.get(path)) ??
    (/^\/assets\/[a-zA-Z0-9_-]+\.woff2$/.test(path) ? path.slice(1) : null);
  if (!name || !["GET", "HEAD"].includes(request.method))
    return new Response("Not found", { status: 404 });
  const file = Bun.file(join(import.meta.dir, "../dist", name));
  return new Response(request.method === "HEAD" ? null : file, {
    headers: {
      "content-type": file.type,
      "content-security-policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "cache-control": "no-cache",
    },
  });
}
