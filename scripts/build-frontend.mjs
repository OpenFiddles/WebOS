import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const legacy = path.join(root, "archive/at/public");
const output = path.join(root, "public");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function run(command, args, label) {
  const result = spawnSync(command, args, { cwd: root, env: process.env, stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error("[SparkOS] " + label + " failed.");
    process.exit(result.status || 1);
  }
}

if (!existsSync(legacy)) throw new Error("Legacy public archive missing: " + legacy);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(legacy, output, { recursive: true, force: true });

// Keep only the two compatibility bridges still used by the TypeScript runtime.
for (const retired of ["js/app.js", "js/boot", "js/os/core", "js/os/mobile", "js/os/window"]) {
  rmSync(path.join(output, retired), { recursive: true, force: true });
}
for (const file of ["AppStorage.js", "Appearance.js", "Branding.js", "Core.js", "DecemberRefresh.js", "DesktopInteractions.js", "DeviceInfo.js", "HostFileBridge.js", "Notifications.js", "Permissions.js", "PlatformCompat.js", "SessionManager.js", "Workspaces.js", "app-registry.js", "filesystem.js"]) {
  rmSync(path.join(output, "js/os/desktop", file), { force: true });
}
for (const retired of ["index.html", "static/index.html", "html/BootScreen_popcorn.html", "html/DisplayManager_PopIT.html", "html/Launcher_Popo.html"]) {
  rmSync(path.join(output, retired), { force: true });
}
console.log("[SparkOS] Shared legacy assets copied; retired desktop entrypoints excluded.");

run(npm, ["test"], "Platform contract tests");
run(npm, ["exec", "--", "tsc", "--noEmit", "-p", "react-front/tsconfig.json"], "React typecheck");
run(npm, ["exec", "--", "vite", "build", "--config", "react-front/vite.config.ts"], "Production Vite build");

// Publish a physical SPA entrypoint for direct navigation to the VM manager.
// This avoids relying on an edge rewrite for a nested route on the static output.
const vmRoute = path.join(output, "vm");
mkdirSync(vmRoute, { recursive: true });
cpSync(path.join(output, "index.html"), path.join(vmRoute, "index.html"));
console.log("[SparkOS] VM manager route entrypoint published at /vm/.");

for (const file of ["index.html", "vm/index.html", "site.webmanifest", "sw.js", "images/icons/1.png", "images/icons/2.png", "images/icons/3.png", "page/dev.api.html"]) {
  if (!existsSync(path.join(output, file))) throw new Error("Production output missing " + file);
}
for (const retired of ["static/index.html", "html/BootScreen_popcorn.html", "html/DisplayManager_PopIT.html", "html/Launcher_Popo.html"]) {
  if (existsSync(path.join(output, retired))) throw new Error("Retired HTML entrypoint was published: " + retired);
}
console.log("[SparkOS] Production React frontend and PWA output verified.");

// Produce a second, isolated Vite build with one inlined application module for file:// recovery.
run(npm, ["exec", "--", "vite", "build", "--config", "react-front/vite.config.ts", "--mode", "portable"], "Portable desktop build");
run(process.execPath, [path.join(root, "scripts/package-portable.mjs")], "Portable HTML packaging");
