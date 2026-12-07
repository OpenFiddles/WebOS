import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const runtime = read("react-front/src/runtime/AppRuntime.ts");
const desktop = read("react-front/src/shell/DesktopSurface.tsx");
const compatibility = read("react-front/src/runtime/AppCompatibility.ts");
const releaseLog = read("react-front/src/apps/ReleaseLogApp.tsx");
const guide = read("react-front/src/apps/MigrationGuideApp.tsx");

test("every sidebar app shortcut is registered as a built-in app", () => {
  const registered = new Set([...runtime.matchAll(/nativeApp\("([^"]+)"/g)].map((match) => match[1]));
  const sidebar = desktop.match(/SYSTEM & TOOLS[\s\S]*?WHAT'S NEW/);
  assert.ok(sidebar, "sidebar sections should exist");
  const sidebarIds = [...sidebar[0].matchAll(/\["([a-z0-9-]+)","[^"]+","[^"]+"\]/g)].map((match) => match[1]);
  for (const id of sidebarIds) assert.ok(registered.has(id), `sidebar app "${id}" must be registered`);
});

test("developer API page is part of the public build input", () => {
  assert.ok(existsSync(new URL("../react-front/public/page/dev.api.html", import.meta.url)));
  const build = read("scripts/build-frontend.mjs");
  assert.match(build, /page\/dev\.api\.html/);
});

test("documented client API methods exist in the runtime", () => {
  for (const method of ["requestUSB", "requestSerial", "requestHID", "requestBluetooth", "requestGPU", "requestXR", "getCurrentPosition", "createElement", "onChange", "resolve"]) {
    assert.ok(compatibility.includes(method), `missing runtime API method: ${method}`);
  }
});

test("onboarding is marked complete only after app launch succeeds", () => {
  assert.match(desktop, /if\(value\)markSeen\(\)/);
  assert.match(desktop, /if\(!cancelled&&result\)/);
});

test("release feed refreshes only when the document is visible", () => {
  assert.match(releaseLog, /if\(document\.visibilityState==="visible"\)void refresh\(\)/);
  assert.match(releaseLog, /requestRef\.current\?\.abort\(\)/);
});

test("migration guide remains discoverable from the sidebar", () => {
  assert.match(desktop, /launch\("migration-guide"\)/);
  assert.match(guide, /one-time onboarding guide/i);
});
