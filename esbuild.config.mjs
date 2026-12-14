// main.js(플러그인) + styles.css(지도 스타일 + 플러그인 스타일)를 만든다.
import esbuild from "esbuild";
import { readFileSync, writeFileSync } from "fs";

await esbuild.build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  format: "cjs",
  target: "es2020",
  platform: "browser",
  external: ["obsidian", "electron"],
  outfile: "main.js",
  loader: { ".html": "text" },
  minify: true,
  logLevel: "info",
});

const css = readFileSync("src/map.generated.css", "utf8") + "\n" + readFileSync("src/plugin.css", "utf8");
writeFileSync("styles.css", "/* 자동 생성: npm run build (src/map.generated.css + src/plugin.css) */\n" + css);
console.log("styles.css", css.length, "bytes");
