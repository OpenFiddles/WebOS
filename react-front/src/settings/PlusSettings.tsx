import { useEffect, useState } from "react";
import "./PlusSettings.css";
import {
  FALLBACK_FEATURES,
  FALLBACK_PRICE,
  fetchPlusEntitlements,
  startPlusCheckout,
  createPlusOrderRequest,
  type PlusEntitlements
} from "../plus/plusClient";

export function PlusSettings() {
  const [entitlements, setEntitlements] = useState<PlusEntitlements | null>(null);
  const [status, setStatus] = useState("Checking your plan…");
  const [busy, setBusy] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await fetchPlusEntitlements();
      if (!alive) return;
      if (!result) {
        setStatus("Plan status is unavailable right now. Your current access is unchanged.");
        return;
      }
      setEntitlements(result);
      if (result.plus) setStatus("SparkOS Plus is active on this account.");
      else if (result.signedIn) setStatus("You are on the free plan.");
      else setStatus("Sign in to the desktop app to upgrade this account.");
    })();
    return () => {
      alive = false;
    };
  }, []);

  const upgrade = async () => {
    setBusy(true);
    if (!entitlements?.paymentsConfigured) {
      setStatus("Creating a pending order request…");
      const request = await createPlusOrderRequest();
      setBusy(false);
      if (request.ok && request.orderId) {
        setOrderId(request.orderId);
        setStatus("Order request created. No payment has been taken and Plus is not active.");
      } else {
        setStatus(request.message || "Could not create an order request.");
      }
      return;
    }
    setStatus("Opening Stripe checkout…");
    const result = await startPlusCheckout();
    if (result.ok && result.url) {
      window.location.href = result.url;
      return;
    }
    setBusy(false);
    setStatus(result.message || "Checkout is unavailable right now.");
  };

  const plus = Boolean(entitlements?.plus);
  const features = entitlements?.features?.length ? entitlements.features : FALLBACK_FEATURES;
  const price = entitlements?.price || FALLBACK_PRICE;
  const paymentsConfigured = Boolean(entitlements?.paymentsConfigured);
  let renews = "";
  if (entitlements?.currentPeriodEnd) {
    const date = new Date(entitlements.currentPeriodEnd);
    if (!Number.isNaN(date.getTime())) renews = " · renews " + date.toLocaleDateString();
  }

  return (
    <div className="ws-plus">
      <section className="ws-plus-card">
        <div className="ws-plus-head">
          <div>
            <span className="ws-plus-eyebrow">SparkOS</span>
            <h2>Plus</h2>
          </div>
          <div className="ws-plus-price">
            <strong>{price.display}</strong>
            <small>{price.note || "per " + price.interval}</small>
          </div>
        </div>
        <p className="ws-plus-lede">
          Cloud sync, synced history, expanded storage, and hosted sandbox access — on top of everything in the free plan.
        </p>
        <ul className="ws-plus-features">
          {features.map(feature => (
            <li key={feature.id} className={feature.unlocked ? "unlocked" : ""}>
              <span aria-hidden="true">{feature.unlocked ? "✓" : "○"}</span>
              <div>
                <strong>{feature.label}</strong>
                <small>{feature.description}</small>
              </div>
            </li>
          ))}
        </ul>
        <div className="ws-plus-actions">
          {plus ? (
            <span className="ws-plus-badge">Plus active{renews}</span>
          ) : (
            <button type="button" onClick={() => void upgrade()} disabled={busy}>
              {busy ? "Please wait…" : paymentsConfigured ? "Upgrade to Plus" : "Request Plus"}
            </button>
          )}
          {entitlements?.signedIn === false && (
            <small>Checkout uses your SparkOS account. Sign in through the desktop boot screen first.</small>
          )}
        </div>
        {!paymentsConfigured && (
          <p className="ws-plus-note">
            Payments are not configured on this deployment yet, so checkout is closed. Nothing is charged.
          </p>
        )}
        {orderId && <p className="ws-plus-status">Order ID: <strong>{orderId}</strong></p>}
        <p className="ws-plus-status" role="status" aria-live="polite">
          {status}
        </p>
      </section>
      <section className="ws-plus-card ws-plus-quiet">
        <h3>What stays free</h3>
        <p>
          Everything the free plan does today — the browser desktop, local apps, and the files on this device — keeps
          working exactly as before. Plus adds extras; it does not take anything away.
        </p>
      </section>
    </div>
  );
}
