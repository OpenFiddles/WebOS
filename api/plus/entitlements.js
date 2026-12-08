"use strict";

// GET /api/plus/entitlements
//
// Answers "is this user on Plus?" for the desktop UI, together with the list of
// extras Plus unlocks. No session (or an unusable one) is answered with the
// free plan instead of an error: the app must keep working for guests and for
// deployments where payments are not configured.

const { readUserFromRequest, getUserEntitlements, freeEntitlements } = require("../../lib/plus");
const { readStripeConfig } = require("../../lib/stripe");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, message: "Method not allowed." });
  }

  const paymentsConfigured = readStripeConfig().checkoutConfigured;
  const user = await readUserFromRequest(req);

  if (!user) {
    return res.status(200).json({
      ok: true,
      signedIn: false,
      user: null,
      ...freeEntitlements({ paymentsConfigured })
    });
  }

  const entitlements = await getUserEntitlements(user.id, { paymentsConfigured });
  return res.status(200).json({
    ok: true,
    signedIn: true,
    user: { id: user.id, email: user.email, isAnonymous: user.isAnonymous },
    ...entitlements
  });
};
