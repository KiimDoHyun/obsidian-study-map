// npm run build      → main.js + styles.css (the plugin release files)
// npm run build:web  → dist/study-map.web.js + dist/study-map.css (the same map for the vault's web page)
import esbuild from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "fs";

const web = process.argv.includes("--web");
const mapCss = readFileSync("src/map/map.css", "utf8");

if (web) {
  mkdirSync("dist", { recursive: true });
  await esbuild.build({
    entryPoints: ["src/web/index.ts"],
    bundle: true,
    format: "iife",
    globalName: "StudyMap",
    target: "es2020",
    platform: "browser",
    outfile: "dist/study-map.web.js",
    minify: true,
    logLevel: "info",
  });
  writeFileSync("dist/study-map.css", mapCss);
} else {
  await esbuild.build({
    entryPoints: ["src/main.ts"],
    bundle: true,
    format: "cjs",
    target: "es2020",
    platform: "browser",
    external: ["obsidian", "electron"],
    outfile: "main.js",
    minify: true,
    logLevel: "info",
  });
  writeFileSync("styles.css", "/* Built by npm run build from src/map/map.css + src/plugin.css */\n" + mapCss + readFileSync("src/plugin.css", "utf8"));
}
