import { copyFile } from "node:fs/promises";

const result = await Bun.build({
  entrypoints: ["studio/main.tsx"],
  target: "browser",
  outdir: "dist/assets",
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!result.success) throw new AggregateError(result.logs, "Studio could not build.");
await copyFile("studio/index.html", "dist/index.html");
console.log("Studio built with local fonts.");
