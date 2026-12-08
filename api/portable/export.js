const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

module.exports = (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const file = path.join(process.cwd(), "public", "sparkos-portable.html");
  let html;
  try {
    html = fs.readFileSync(file);
  } catch {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      error: "The portable desktop bundle is not available in this deployment.",
      code: "PORTABLE_BUNDLE_MISSING"
    });
  }

  const digest = crypto.createHash("sha256").update(html).digest("hex");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="SparkOS-Desktop-Portable.html"');
  res.setHeader("Content-Length", String(html.length));
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-SparkOS-Portable-SHA256", digest);
  if (req.method === "HEAD") return res.status(200).end();
  return res.status(200).send(html);
};
