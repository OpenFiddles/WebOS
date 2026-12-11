"use strict";

// Keep the public endpoint URLs stable while deploying one function for all
// Cloud Compute actions.
const handlers = {
  control: require("../../lib/cloud-compute-api/control"),
  instances: require("../../lib/cloud-compute-api/instances"),
  jobs: require("../../lib/cloud-compute-api/jobs"),
  run: require("../../lib/cloud-compute-api/run"),
  status: require("../../lib/cloud-compute-api/status")
};

module.exports = async (req, res) => {
  const rawAction = req.query && req.query.action;
  const action = Array.isArray(rawAction) ? rawAction[0] : rawAction;
  const handler = typeof action === "string" ? handlers[action] : null;
  if (!handler) {
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(404).json({ ok: false, message: "Cloud Compute endpoint not found." });
  }
  return handler(req, res);
};