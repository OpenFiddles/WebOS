import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const runtime = read("react-front/src/runtime/AppRuntime.ts");
const desktop = read("react-front/src/shell/DesktopSurface.tsx");
const compatibility = read("react-front/src/runtime/AppCompatibility.ts");
const releaseLog = read("react-front/src/apps/ReleaseLogApp.tsx");
const guide = read("react-front/src/apps/MigrationGuideApp.tsx");

test("desktop navigation keeps launcher, pinned dock, and running windows distinct", () => {
  const dock = read("react-front/src/shell/WebOSLiquidDock.tsx");
  assert.match(desktop, /aria-label="Open application launcher"/);
  assert.match(desktop, /aria-label="Running applications"/);
  assert.match(desktop, /apps\.filter\(app => app\.dock\)/);
  assert.match(dock, /aria-label="Pinned applications"/);
  assert.doesNotMatch(desktop, /webos-navigation-sidebar|desktop-icons/);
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
  assert.match(desktop, /if\s*\(\s*value\s*\)\s*markSeen\(\)/);
  assert.match(desktop, /if\s*\(\s*!cancelled\s*&&\s*result\s*\)/);
});

test("release feed refreshes only when the document is visible", () => {
  assert.match(releaseLog, /if\(document\.visibilityState==="visible"\)void refresh\(\)/);
  assert.match(releaseLog, /requestRef\.current\?\.abort\(\)/);
});

test("migration guide remains available through startup onboarding and the app registry", () => {
  assert.match(desktop, /launch\("migration-guide"\)/);
  assert.match(runtime, /nativeApp\("migration-guide"/);
  assert.match(guide, /one-time onboarding guide/i);
});


test("Unkernel window dimensions stay within narrow viewports", () => {
  const unkernel = read("react-front/src/runtime/UnkernelApp.ts");
  assert.match(unkernel, /export function getUnkernelWindowBounds/);
  assert.match(unkernel, /Math\.min\(960, viewportWidth - 32\)/);
  assert.match(unkernel, /Math\.min\(680, viewportHeight - 96\)/);
  assert.doesNotMatch(unkernel, /Math\.max\(560, window\.innerWidth/);
  assert.doesNotMatch(unkernel, /Math\.max\(420, window\.innerHeight/);
  assert.match(unkernel, /flex-wrap:wrap/);
  assert.match(unkernel, /min-width:0/);
  assert.match(unkernel, /removeEventListener\("resize", constrainWindowToViewport\)/);
});


test("permission requests are rendered by SparkOS and never use browser confirmation", () => {
  const compatibility = read("react-front/src/runtime/AppCompatibility.ts");
  const prompt = read("react-front/src/shell/PermissionPrompt.tsx");
  const mount = read("react-front/src/runtime/UnkernelWebOSMount.ts");
  const desktop = read("react-front/src/shell/DesktopSurface.tsx");
  assert.match(compatibility, /webos:permission-request/);
  assert.match(compatibility, /WebOSPermissionPromptReady/);
  assert.doesNotMatch(compatibility, /window\\.confirm/);
  assert.match(prompt, /role="alertdialog"/);
  assert.match(prompt, /Allow/);
  assert.match(prompt, /Deny/);
  assert.match(desktop, /<PermissionPrompt\\s*\\/>/);
  assert.doesNotMatch(mount, /window\\.confirm/);
  assert.match(mount, /SparkOS permission service is unavailable/);
});
