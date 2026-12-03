/**
 * WebOS Node.js server.
 * Serves the desktop application and a small set of first-party API endpoints.
 * The built-in WebOS Browser and its server-side proxy have been removed.
 */
if (!process.env.VERCEL) require("dotenv").config();

const express = require("express");
const path = require("node:path");

const app = express();
app.set("trust proxy", 1); // Vercel's trusted proxy supplies the client IP for per-client API limits.
const publicDirectory = path.join(__dirname, "public");

// Allow the bundled Capacitor app (https://localhost) to call the hosted API.
// Browser deployments remain same-origin; only the native app origins are added.
const nativeAppOrigins = new Set(["https://localhost", "capacitor://localhost", "http://localhost"]);
app.use("/api", (req, res, next) => {
  const origin = req.get("Origin");
  if (origin && nativeAppOrigins.has(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") return res.sendStatus(origin && nativeAppOrigins.has(origin) ? 204 : 403);
  next();
});

app.use(express.json({ limit: "1mb" }));

// Keep /desktop/ on the same proven iframe host as /. The React migration
// preview is not yet feature-complete and must not replace the working runtime.
// Serve the canonical host before express.static can pick up public/desktop/.
app.get(["/desktop", "/desktop/"], (_req, res) => {
  res.sendFile(path.join(publicDirectory, "index.html"));
});

app.use(express.static(publicDirectory));

// Public marketing pages live under /page; keep / serving the WebOS desktop.
app.get("/page", (_req, res) => res.redirect(301, "/page/"));
app.get("/page/*", (req, res, next) => {
  const requested = path.join(publicDirectory, "page", req.params[0] || "index.html");
  if (!requested.startsWith(path.join(publicDirectory, "page") + path.sep)) return res.status(400).send("Invalid page path");
  res.sendFile(requested, err => { if (err) next(); });
});

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    ok: true,
    runtime: "node",
    node: process.version
  });
});

function isAllowedWebOSNetworkOrigin(origin) {
  if (!origin) return false;
  if (nativeAppOrigins.has(origin)) return true;
  const configured = (process.env.WEBOS_ALLOWED_NETWORK_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean);
  return new Set(["https://web-os-iota.vercel.app", "http://localhost", "http://127.0.0.1", ...configured]).has(origin);
}
function requireWebOSNetworkOrigin(req, res, next) {
  if (!isAllowedWebOSNetworkOrigin(req.get("Origin"))) return res.status(403).json({ ok:false, error:"WEBOS_ORIGIN_REQUIRED", message:"This operation requires an approved WebOS origin." });
  next();
}
const networkRateBuckets = new Map();
function allowNetworkRequest(req) {
  const now=Date.now(), key=String(req.ip||req.socket?.remoteAddress||"unknown");
  let bucket=networkRateBuckets.get(key);
  if(!bucket||now-bucket.startedAt>=60000){bucket={startedAt:now,count:0};networkRateBuckets.set(key,bucket);}
  bucket.count++;
  if(networkRateBuckets.size>5000) for(const [id,value] of networkRateBuckets) if(now-value.startedAt>=60000) networkRateBuckets.delete(id);
  return bucket.count<=60;
}
function normalizeDnsHostname(value) {
  if(typeof value!=="string") throw new TypeError("A hostname string is required.");
  const hostname=value.trim().toLowerCase().replace(/\.$/,"");
  if(!hostname||hostname.length>253||!hostname.includes(".")) throw new TypeError("A fully qualified DNS hostname is required.");
  const labels=hostname.split(".");
  if(labels.some(label=>!label||label.length>63||!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) throw new TypeError("The DNS hostname is invalid.");
  if(["localhost","local","internal","test","invalid","example","onion"].some(suffix=>hostname===suffix||hostname.endsWith("."+suffix))||hostname.endsWith(".home.arpa")) throw new TypeError("Local and reserved DNS names are not accepted.");
  return hostname;
}
function isPublicIPv4(value) {
  if(typeof value!=="string"||!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) return false;
  const octets=value.split(".").map(Number);
  if(octets.some(part=>part<0||part>255)) return false;
  const [a,b,c]=octets;
  if(a===0||a===10||a===127||a>=224) return false;
  if(a===100&&b>=64&&b<=127) return false;
  if(a===169&&b===254) return false;
  if(a===172&&b>=16&&b<=31) return false;
  if(a===192&&(b===168||(b===0&&(c===0||c===2))||(b===88&&c===99)||(b===0&&c===0))) return false;
  if(a===198&&(b===18||b===19||(b===51&&c===100))) return false;
  if(a===203&&b===0&&c===113) return false;
  return true;
}
async function resolveNetworkIPv4(hostname) {
  const endpoints=[
    "https://dns.google/resolve?name="+encodeURIComponent(hostname)+"&type=A",
    "https://cloudflare-dns.com/dns-query?name="+encodeURIComponent(hostname)+"&type=A"
  ];
  let lastError;
  for(const endpoint of endpoints){
    try{
      const response=await fetch(endpoint,{headers:{Accept:"application/dns-json"},cache:"no-store",signal:AbortSignal.timeout(5000)});
      if(!response.ok) throw new Error("Resolver HTTP "+response.status);
      const answer=await response.json();
      if(answer.Status!==0) throw new Error("DNS response status "+answer.Status);
      const records=(answer.Answer||[]).filter(record=>record.type===1&&isPublicIPv4(record.data));
      const addresses=[...new Set(records.map(record=>record.data))];
      if(!addresses.length) throw new Error("No public IPv4 answer was returned.");
      const ttl=Math.max(30,Math.min(300,Math.min(...records.map(record=>Number(record.TTL)||60))));
      return {hostname,addresses,ttl};
    }catch(error){lastError=error;}
  }
  throw new Error(lastError?.message||"DNS resolution failed.");
}
app.get("/api/network/v1/health",(_req,res)=>{
  res.set("Cache-Control","no-store");
  res.status(200).json({ok:true,service:"webos-network",version:1,runtime:"node",transport:"request-response"});
});
app.get("/api/network/v1/capabilities",(_req,res)=>{
  res.set("Cache-Control","no-store");
  res.status(200).json({ok:true,version:1,services:{dns:true,ipv4:true,diagnostics:true,tcpRelay:false,persistentTunnel:false},integrations:{webosApi:true,unkernelOptional:true,upstreamWispIndependent:true},limits:{dnsRecordTypes:["A"],maxHostnameLength:253,requestRatePerMinute:60}});
});
app.get("/api/network/v1/policy",(_req,res)=>{
  res.set("Cache-Control","no-store");
  res.status(200).json({ok:true,version:1,access:"approved-webos-origin",unkernelRequiresWebOSApi:false,unkernelMayUseIndependentNetworking:true,allowedOperations:["public-ipv4-dns-resolution","connectivity-diagnostics"],prohibitedOperations:["arbitrary-proxy","arbitrary-tcp-relay","persistent-tunnel"]});
});
app.post("/api/network/v1/resolve",requireWebOSNetworkOrigin,async(req,res)=>{
  res.set("Cache-Control","no-store");
  if(!allowNetworkRequest(req)) return res.status(429).json({ok:false,error:"RATE_LIMITED",message:"DNS request limit reached. Try again shortly."});
  let hostname;
  try{hostname=normalizeDnsHostname(req.body?.hostname);}catch(error){return res.status(400).json({ok:false,error:"INVALID_HOSTNAME",message:error.message});}
  try{return res.status(200).json({ok:true,...await resolveNetworkIPv4(hostname)});}
  catch(error){return res.status(502).json({ok:false,error:"DNS_RESOLUTION_FAILED",hostname,message:error?.message||"DNS resolution failed."});}
});
app.post("/api/network/v1/diagnostics",requireWebOSNetworkOrigin,async(req,res)=>{
  res.set("Cache-Control","no-store");
  if(!allowNetworkRequest(req)) return res.status(429).json({ok:false,error:"RATE_LIMITED",message:"Network diagnostics limit reached. Try again shortly."});
  const checks=await Promise.all(["deb.debian.org","security.debian.org"].map(async hostname=>{
    try{return {hostname,ok:true,...await resolveNetworkIPv4(hostname)};}
    catch(error){return {hostname,ok:false,error:error?.message||"DNS resolution failed."};}
  }));
  return res.status(checks.every(item=>item.ok)?200:502).json({ok:checks.every(item=>item.ok),checks});
});

function getSupabasePublicKey() {
  // Prefer the current publishable key; retain the legacy anon key as a fallback.
  return process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "";
}

app.get("/api/cloud/config", (_req, res) => {
  res.set("Cache-Control", "no-store");
  const url = process.env.SUPABASE_URL || "";
  const publicKey = getSupabasePublicKey();
  let validUrl = false;
  try { const parsed = new URL(url); validUrl = parsed.protocol === "https:" && parsed.hostname.endsWith(".supabase.co"); } catch (_) {}
  if (!validUrl || !publicKey) return res.status(200).json({ configured:false, message:"Cloud accounts are not configured. WebOS will continue in local mode." });
  return res.status(200).json({ configured:true, url, anonKey:publicKey, turnstileSiteKey:process.env.TURNSTILE_SITE_KEY || "" });
});

app.post("/api/turnstile/verify", async (req,res) => {
  res.set("Cache-Control","no-store");
  const secret=process.env.TURNSTILE_SECRET_KEY || "";
  const token=typeof req.body?.token==="string"?req.body.token:"";
  if(!secret)return res.status(503).json({success:false,message:"Turnstile server verification is not configured."});
  if(!token || token.length>4096)return res.status(400).json({success:false,message:"A valid security token is required."});
  try{
    const body=new URLSearchParams({secret,response:token});
    const response=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
    const result=await response.json();
    const allowed=(process.env.TURNSTILE_ALLOWED_HOSTNAMES||"").split(",").map(value=>value.trim().toLowerCase()).filter(Boolean);
    const hostname=String(result.hostname||"").toLowerCase();
    if(!response.ok || !result.success || (allowed.length && !allowed.includes(hostname))){
      return res.status(403).json({success:false,message:"Security verification failed. Please retry."});
    }
    return res.status(200).json({success:true});
  }catch(error){
    console.error("[WebOS Turnstile] Verification request failed:",error?.message||error);
    return res.status(502).json({success:false,message:"Security verification is temporarily unavailable."});
  }
});

app.get("/api/media/config", (_req,res) => { res.set("Cache-Control","no-store"); res.json({workerUrl:process.env.MEDIA_WORKER_URL||""}); });

app.get("/api/os-check", (_req, res) => {
  const configured = Boolean(process.env.SUPABASE_URL && getSupabasePublicKey());
  return res.status(200).json({ status:configured?"Cloud configuration present":"Local mode", configured });
});

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(publicDirectory, "index.html"));
});

if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log("WebOS Node.js server listening on port " + port));
}

module.exports = app;
