"use strict";
const { readUserFromRequest } = require("../../lib/plus");
const { listInstances } = require("../../lib/google-compute");
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ ok: false, message: "Method not allowed." }); }
  const user = await readUserFromRequest(req);
  if (!user) return res.status(401).json({ ok: false, message: "Sign in to SparkOS first." });
  if (user.isAnonymous) return res.status(403).json({ ok: false, message: "A registered SparkOS account is required." });
  try {
    const instances = await listInstances(user.id);
    return res.status(200).json({
      ok: true, provider: "Google Compute Engine",
      projectId: process.env.GOOGLE_CLOUD_PROJECT_ID,
      instances,
      totals: { instances: instances.length, running: instances.filter(item => item.status === "RUNNING").length }
    });
  } catch (error) {
    console.error("[SparkOS Cloud Compute] Instance inventory failed:", error && error.message);
    return res.status(503).json({ ok: false, message: error instanceof Error ? error.message : "Google Cloud inventory is unavailable." });
  }
};
