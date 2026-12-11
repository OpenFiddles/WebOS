"use strict";

const drive = require("../../lib/google-drive");

module.exports.config = { api: { bodyParser: { sizeLimit: "5mb" } } };

const ACTIONS = {
  connect: drive.startConnect,
  callback: drive.callback,
  files: drive.files,
  status: drive.status,
  "picker-config": drive.pickerConfig,
  upload: drive.upload,
  download: drive.download,
  disconnect: drive.disconnect
};

function actionFromRequest(req) {
  if (req && req.query && typeof req.query.action === "string") return req.query.action.toLowerCase();
  const path = String((req && req.url) || "").split("?")[0].replace(/\/+$/, "");
  return path.slice(path.lastIndexOf("/") + 1).toLowerCase();
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const action = actionFromRequest(req);
  const handler = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
  if (!handler) return res.status(404).json({ ok: false, error: "NOT_FOUND", message: "Unknown Google Drive action." });
  try {
    return await handler(req, res);
  } catch (error) {
    console.error("[SparkOS Drive] Request failed:", error && error.message);
    if (!res.headersSent) return res.status(503).json({ ok: false, error: "GOOGLE_DRIVE_UNAVAILABLE", message: "Google Drive is temporarily unavailable or not configured." });
  }
};
