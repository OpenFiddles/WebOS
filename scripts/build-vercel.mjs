import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function fail(message) {
  console.error("\n[WebOS build] " + message);
  process.exit(1);
}

function run(command, args) {
  console.log("\n[WebOS build] " + [command, ...args].join(" "));
  const result = spawnSync(command, args, {
    cwd: root,
    env: process.env,
    stdio: "inherit",
    shell: process.platform === "win32"
  });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) fail("Command failed with exit code " + result.status);
}

const requiredFiles = [
  "server.js",
  "public/index.html",
  "public/html/BootScreen_popcorn.html",
  "public/js/os/desktop/CloudSync.js"
];

for (const file of requiredFiles) {
  if (!existsSync(path.join(root, file))) fail("Required production file is missing: " + file);
}

const server = readFileSync(path.join(root, "server.js"), "utf8");
const cloudSync = readFileSync(path.join(root, "public/js/os/desktop/CloudSync.js"), "utf8");
if (!server.includes("/api/cloud/config") || !cloudSync.includes("/api/cloud/config")) {
  fail("The existing same-domain Supabase configuration route was not found.");
}

console.log("[WebOS build] Existing HTML boot/login and Supabase integration verified.");
run(npm, ["run", "build:desktop"]);

const manifestPath = path.join(root, "public/desktop/manifest.json");
if (!existsSync(manifestPath)) fail("Vite did not produce public/desktop/manifest.json.");

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (error) {
  fail("The desktop build manifest is invalid: " + error.message);
}
if (!Object.keys(manifest).length) fail("The desktop build manifest is empty.");

console.log("\n[WebOS build] Production assets are ready:");
console.log("  - Existing WebOS Node.js server and /api routes");
console.log("  - Existing HTML/CSS/JS boot, login, and Supabase flow");
console.log("  - React/Vite desktop at /desktop/");
console.log("[WebOS build] Vercel will package server.js with public/** using vercel.json.");
