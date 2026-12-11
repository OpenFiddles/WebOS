import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";

type PromptRequest = {
  appId: string;
  permission: string;
  reason: string;
  resolve: (allowed: boolean) => void;
};

const permissionNames: Record<string, string> = {
  "filesystem.read": "Read files",
  "filesystem.write": "Create and edit files",
  "filesystem.delete": "Delete files",
  "clipboard.read": "Read clipboard",
  "clipboard.write": "Write to clipboard",
  "location": "Access location",
  "camera": "Use camera",
  "microphone": "Use microphone",
};

export function PermissionPrompt() {
  const [request, setRequest] = useState<PromptRequest | null>(null);
  const requestRef = useRef<PromptRequest | null>(null);

  useEffect(() => {
    const handleRequest = (event: Event) => {
      const detail = (event as CustomEvent<PromptRequest>).detail;
      if (!detail || requestRef.current) {
        detail?.resolve(false);
        return;
      }
      requestRef.current = detail;
      setRequest(detail);
    };
    window.WebOSPermissionPromptReady = true;
    window.addEventListener("webos:permission-request", handleRequest);
    return () => {
      window.removeEventListener("webos:permission-request", handleRequest);
      window.WebOSPermissionPromptReady = false;
      requestRef.current?.resolve(false);
      requestRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        decide(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [request]);

  const decide = (allowed: boolean) => {
    const pending = requestRef.current;
    requestRef.current = null;
    setRequest(null);
    pending?.resolve(allowed);
  };

  if (!request) return null;
  const appName = request.appId === "unkernel" ? "Unkernel" : request.appId.replace(/[-_]/g, " ");
  const reasonParts = request.reason.split(/\n\s*\n/);
  const description = reasonParts.length > 1 ? reasonParts.slice(1).join("\n\n") : request.reason;

  return <div className="spark-permission-backdrop" onMouseDown={event => {
    if (event.target === event.currentTarget) decide(false);
  }}>
    <section className="spark-permission-dialog" role="alertdialog" aria-modal="true"
      aria-labelledby="spark-permission-title" aria-describedby="spark-permission-description">
      <div className="spark-permission-heading">
        <span className="spark-permission-icon"><ShieldCheck size={21} /></span>
        <div><p className="spark-permission-eyebrow">SPARKOS SECURITY</p><h2 id="spark-permission-title">Permission request</h2></div>
      </div>
      <p className="spark-permission-requester"><strong>{appName}</strong> wants permission to:</p>
      <div className="spark-permission-capability">{permissionNames[request.permission] || request.permission}</div>
      <p className="spark-permission-scope" id="spark-permission-description">{description || "This capability will be available to this application."}</p>
      <p className="spark-permission-footnote">You can review or revoke app permissions in SparkOS settings.</p>
      <div className="spark-permission-actions">
        <button type="button" className="spark-permission-deny" onClick={() => decide(false)}>Deny</button>
        <button type="button" className="spark-permission-allow" autoFocus onClick={() => decide(true)}>Allow</button>
      </div>
    </section>
  </div>;
}
