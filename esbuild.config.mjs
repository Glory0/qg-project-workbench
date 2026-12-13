import esbuild from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const watch = process.argv.includes("--watch");
const outdir = "dist";

await mkdir(outdir, { recursive: true });
const options = {
  entryPoints: [path.join("src", "main.ts")],
  bundle: true,
  external: ["obsidian", "electron"],
  format: "cjs",
  target: "es2018",
  outfile: path.join(outdir, "main.js"),
  sourcemap: watch ? "inline" : false,
  treeShaking: true,
  logLevel: "info",
};

if (watch) {
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
}

await Promise.all([
  copyFile("manifest.json", path.join(outdir, "manifest.json")),
  copyFile("styles.css", path.join(outdir, "styles.css")),
]);
