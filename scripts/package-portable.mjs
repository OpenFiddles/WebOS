import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const buildDir = path.join(root, ".sparkos-portable-build");
const productionDir = path.join(root, "public");
const outputFile = path.join(productionDir, "sparkos-portable.html");
const maxBytes = 48 * 1024 * 1024;

function walk(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full, base) : entry.isFile() ? [path.relative(base, full).split(path.sep).join("/")] : [];
  });
}
function mime(file) {
  return ({ ".css":"text/css", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".svg":"image/svg+xml", ".png":"image/png", ".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".webp":"image/webp", ".gif":"image/gif", ".ico":"image/x-icon", ".woff":"font/woff", ".woff2":"font/woff2", ".ttf":"font/ttf", ".wasm":"application/wasm", ".txt":"text/plain" })[path.extname(file).toLowerCase()] || "application/octet-stream";
}
function dataUri(file) {
  return "data:" + mime(file) + ";base64," + readFileSync(file).toString("base64");
}
function localFile(url, currentFile) {
  try {
    const clean = decodeURIComponent(String(url).split(/[?#]/, 1)[0]);
    if (!clean || clean.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(clean)) return null;
    const relative = clean.startsWith("/")
      ? clean.slice(1)
      : path.posix.normalize(path.posix.join(path.posix.dirname(currentFile), clean));
    const resolved = path.resolve(buildDir, relative);
    return resolved.startsWith(buildDir + path.sep) && existsSync(resolved) && statSync(resolved).isFile()
      ? { file: resolved, relative: path.relative(buildDir, resolved).split(path.sep).join("/") }
      : null;
  } catch { return null; }
}
function inlineCss(source, currentFile, seen = new Set()) {
  source = source.replace(/@import\s+(?:url\()?\s*["']?([^"'\s)]+)["']?\s*\)?\s*([^;]*);/gi, (whole, url, media) => {
    const found = localFile(url, currentFile);
    if (!found || seen.has(found.relative)) return "";
    seen.add(found.relative);
    const imported = inlineCss(readFileSync(found.file, "utf8"), found.relative, seen);
    return media && media.trim() ? "@media " + media.trim() + "{" + imported + "}" : imported;
  });
  return source.replace(/url\(\s*["']?([^"'\s)]+)["']?\s*\)/gi, (whole, url) => {
    if (/^(data:|#)/i.test(url)) return whole;
    if (/^https?:/i.test(url) || url.startsWith("//")) return 'url("data:,")';
    const found = localFile(url, currentFile);
    return found ? 'url("' + dataUri(found.file) + '")' : 'url("data:,")';
  });
}
function attr(tag, name) {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*['\"]([^'\"]*)['\"]", "i"));
  return match?.[1] || "";
}
function safeScript(source) { return source.replace(/<\/script/gi, "<\\/script"); }

if (!existsSync(path.join(buildDir, "index.html"))) throw new Error("Portable Vite build did not emit index.html.");
for (const dir of ["css", "images", "js/os/desktop"]) {
  const from = path.join(productionDir, dir);
  if (existsSync(from)) cpSync(from, path.join(buildDir, dir), { recursive: true, force: true });
}

let html = readFileSync(path.join(buildDir, "index.html"), "utf8");
const cssSeen = new Set();
html = html.replace(/<link\b[^>]*>/gi, tag => {
  const rel = attr(tag, "rel").toLowerCase();
  const href = attr(tag, "href");
  if (rel === "stylesheet" && href) {
    const found = localFile(href, "index.html");
    if (!found) throw new Error("Portable stylesheet is missing: " + href);
    if (cssSeen.has(found.relative)) return "";
    cssSeen.add(found.relative);
    return "<style>/* " + found.relative.replace(/\*\//g, "") + " */\n" + inlineCss(readFileSync(found.file, "utf8"), found.relative) + "</style>";
  }
  return "";
});

let inlinedEntry = false;
html = html.replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (whole, before, src) => {
  const type = (before + " " + (whole.match(/type=["']([^"']+)["']/i)?.[1] || "")).toLowerCase();
  if (!type.includes("module") || inlinedEntry) return "";
  const found = localFile(src, "index.html");
  if (!found || !found.relative.endsWith(".js")) throw new Error("Portable application entry module is missing: " + src);
  const entrySource = readFileSync(found.file, "utf8");
  const syntax = spawnSync(process.execPath, ["--check", "--input-type=commonjs"], { input: entrySource, encoding: "utf8" });
  if (syntax.status !== 0) throw new Error("Portable classic-script JavaScript failed syntax validation: " + (syntax.stderr || syntax.stdout || "unknown parser error"));
  inlinedEntry = true;
  return "<script>" + safeScript(entrySource) + "</script>";
});
if (!inlinedEntry) throw new Error("Portable build did not contain a module entrypoint.");
html = html.replace(/<link\b[^>]*rel=["'](?:modulepreload|manifest|canonical|search|apple-touch-icon|icon)["'][^>]*>/gi, "");
html = html.replace(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>\s*<\/script>/gi, "");

const assetFiles = [
  ...walk(path.join(buildDir, "css")).map(file => "css/" + file),
  ...walk(path.join(buildDir, "images")).map(file => "images/" + file),
  ...walk(path.join(buildDir, "js/os/desktop")).map(file => "js/os/desktop/" + file),
  ...walk(path.join(buildDir, "assets"))
    .filter(file => !file.endsWith(".map") && !file.endsWith(".css"))
    .map(file => "assets/" + file),
];
const assetMap = {};
let rawAssetBytes = 0;
for (const relative of [...new Set(assetFiles)]) {
  const full = path.join(buildDir, relative);
  if (!existsSync(full) || !statSync(full).isFile()) continue;
  const size = statSync(full).size;
  if (size > 12 * 1024 * 1024) continue; // Guest disk images are intentionally not embedded.
  rawAssetBytes += size;
  if (rawAssetBytes > maxBytes) throw new Error("Portable asset payload exceeds the 48 MiB safety limit.");
  assetMap["/" + relative] = { type: mime(full), data: readFileSync(full).toString("base64") };
}
const assetBootstrap = `<script>
(() => {
  window.__SPARKOS_PORTABLE__ = true;
  document.documentElement.dataset.sparkosPortable = "true";
  const encoded = ${JSON.stringify(assetMap)};
  const urls = new Map();
  for (const [path, item] of Object.entries(encoded)) {
    const binary = atob(item.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    urls.set(path, URL.createObjectURL(new Blob([bytes], { type: item.type })));
  }
  const resolve = value => {
    const raw = value && typeof value === "object" && "url" in value ? value.url : String(value || "");
    if (!raw || /^(data:|blob:|https?:|javascript:)/i.test(raw)) return null;
    try { const url = new URL(raw, location.href); return urls.get(decodeURIComponent(url.pathname)) || null; }
    catch { return null; }
  };
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const mapped = resolve(input);
    return mapped ? nativeFetch(mapped, init) : nativeFetch(input, init);
  };
  for (const [Ctor, property] of [[HTMLImageElement,"src"],[HTMLScriptElement,"src"],[HTMLIFrameElement,"src"],[HTMLAudioElement,"src"],[HTMLVideoElement,"src"],[HTMLSourceElement,"src"],[HTMLLinkElement,"href"]]) {
    if (!Ctor) continue;
    const descriptor = Object.getOwnPropertyDescriptor(Ctor.prototype, property);
    if (!descriptor || !descriptor.set || !descriptor.get) continue;
    Object.defineProperty(Ctor.prototype, property, { configurable: true, enumerable: descriptor.enumerable,
      get() { return descriptor.get.call(this); },
      set(value) { descriptor.set.call(this, resolve(value) || value); }
    });
  }
  if (window.Worker) {
    const NativeWorker = window.Worker;
    window.Worker = class SparkOSPortableWorker extends NativeWorker {
      constructor(url, options) { super(resolve(url) || url, options); }
    };
  }
})();
</script>`;
const buildStamp = new Date().toISOString();
const payloadHash = createHash("sha256").update(html).update(JSON.stringify(assetMap)).digest("hex");
html = html.replace("</head>", '<meta name="sparkos-portable-build" content="' + buildStamp + '"><meta name="sparkos-portable-integrity" content="sha256-' + payloadHash + '">' + assetBootstrap + "</head>");
html = html.replace("<body", '<body data-sparkos-portable="true"');
html = html.replace("<div id=\"root\"></div>", '<div id="sparkos-portable-banner" role="status">SPARKOS PORTABLE · RECOVERY MODE · ' + buildStamp.slice(0, 10) + '</div><div id="root"></div>');
html = html.replace("</head>", '<style>#sparkos-portable-banner{position:fixed;z-index:2147483000;top:8px;right:10px;padding:6px 10px;border:1px solid rgba(125,211,252,.35);border-radius:999px;background:rgba(8,20,38,.82);color:#bae6fd;font:700 9px/1.2 system-ui,sans-serif;letter-spacing:.12em;pointer-events:none;backdrop-filter:blur(12px)}@media(max-width:600px){#sparkos-portable-banner{top:5px;right:5px;font-size:8px}}</style></head>');
for (const match of html.matchAll(/<script\\b[^>]*>([\\s\\S]*?)<\\/script>/gi)) {
  const source = match[1].trim();
  if (!source) continue;
  const syntax = spawnSync(process.execPath, ["--check", "--input-type=commonjs"], { input: source, encoding: "utf8" });
  if (syntax.status !== 0) throw new Error("An embedded portable HTML script failed syntax validation: " + (syntax.stderr || syntax.stdout || "unknown parser error"));
}
const markupOnly = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
if (/<script\b[^>]*\bsrc=/i.test(markupOnly) || /<link\b[^>]*rel=["']stylesheet["'][^>]*href=/i.test(markupOnly)) {
  throw new Error("Portable HTML still contains an external script or stylesheet.");
}
if (Buffer.byteLength(html, "utf8") > maxBytes) throw new Error("Generated portable HTML exceeds the 48 MiB limit.");
writeFileSync(outputFile, html);
rmSync(buildDir, { recursive: true, force: true });
console.log("[SparkOS] Portable HTML generated: " + (Buffer.byteLength(html) / 1024 / 1024).toFixed(2) + " MiB; assets " + Object.keys(assetMap).length + "; payload SHA-256 " + payloadHash);
