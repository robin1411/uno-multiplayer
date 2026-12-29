// Rebuild the standalone bundle after the game changes in the Muse Space.
//
//   bun rebuild.mjs [client-dist-dir]
//
// 1. Copies ../server/src/actions.ts to src/actions.ts (import pointed at
//    the local shim) and rebundles server.mjs.
// 2. When a client dist dir is given (the Space build output containing
//    index.html + assets/), copies it into public/ and re-adds the PWA
//    manifest/theme tags. public/icons/ and the manifest are kept.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));

// 1. server bundle (actions + schema — a schema table added in the
// Space but not copied here bundles as undefined and crashes at
// runtime, which is exactly how fcm_tokens first shipped)
cpSync(join(ROOT, "../server/src/schema.ts"), join(ROOT, "src/schema.ts"));
const engine = readFileSync(join(ROOT, "../server/src/actions.ts"), "utf8");
writeFileSync(
  join(ROOT, "src/actions.ts"),
  engine.replace(
    'from "@hatch/space-sdk"',
    'from "./space-sdk-shim"',
  ),
);
execFileSync(
  "bun",
  [
    "build",
    "./src/server-entry.ts",
    "--target=node",
    "--external",
    "node:sqlite",
    "--outfile",
    "./server.mjs",
  ],
  { cwd: ROOT, stdio: "inherit" },
);
console.log("server.mjs rebuilt");

// 2. client bundle (optional)
const dist = process.argv[2];
if (dist) {
  if (!existsSync(join(dist, "index.html"))) {
    throw new Error(`no index.html in ${dist}`);
  }
  for (const name of readdirSync(join(ROOT, "public"))) {
    if (name === "icons" || name === "manifest.webmanifest" || name === "sw.js") continue;
    rmSync(join(ROOT, "public", name), { recursive: true, force: true });
  }
  // Only the client itself — never the build dir's data/manifest extras.
  cpSync(join(dist, "index.html"), join(ROOT, "public/index.html"));
  cpSync(join(dist, "assets"), join(ROOT, "public/assets"), { recursive: true });
  const indexPath = join(ROOT, "public/index.html");
  let html = readFileSync(indexPath, "utf8");
  if (!html.includes("manifest.webmanifest")) {
    html = html.replace(
      "</title>",
      `</title>\n    <meta name="theme-color" content="#08080c" />\n    <link rel="manifest" href="./manifest.webmanifest" />\n    <link rel="apple-touch-icon" href="./icons/icon-192.png" />`,
    );
    writeFileSync(indexPath, html);
  }
  console.log("public/ updated from", dist);
}
