"use client";

import { useState } from "react";
import { Download, Trash2, ShieldCheck, Lock, AlertTriangle, RefreshCw, History } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface AuditLogItem {
  id: string;
  action: string;
  resource: string | null;
  at: string;
}

interface PrivacyControlsProps {
  initialAuditEvents: AuditLogItem[];
}

export function PrivacyControls({ initialAuditEvents }: PrivacyControlsProps) {
  const [auditEvents, setAuditEvents] = useState<AuditLogItem[]>(initialAuditEvents);
  const [exporting, setExporting] = useState(false);
  const [purging, setPurging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteText, setConfirmDeleteText] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const refreshAudit = async () => {
    try {
      const res = await fetch("/api/user/audit");
      if (res.ok) {
        const data = await res.json();
        setAuditEvents(data.events || []);
      }
    } catch {
      // Ignore
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/user/export");
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error?.message || "Export failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mailmind-data-export.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({ type: "success", text: "Your encrypted-token-free data archive has been downloaded." });
      refreshAudit();
    } catch (err: any) {
      setFeedback({ type: "error", text: err?.message || "Unable to export user data." });
    } finally {
      setExporting(false);
    }
  };

  const handlePurgeData = async () => {
    if (!confirm("Purge all synced emails, AI analysis, embeddings, tasks, deadlines, and disconnect all mailboxes? Your login profile will be preserved.")) {
      return;
    }
    setPurging(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/user/me?scope=data", { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error?.message || "Purge failed");
      }
      const data = await res.json();
      setFeedback({
        type: "success",
        text: `Purged ${data.deletedEmails} emails, ${data.deletedTasks} tasks, and revoked ${data.deletedAccounts} mailbox connection(s).`,
      });
      refreshAudit();
    } catch (err: any) {
      setFeedback({ type: "error", text: err?.message || "Failed to purge synced data." });
    } finally {
      setPurging(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (confirmDeleteText !== "DELETE") return;
    setDeleting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/user/me?scope=account", { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error?.message || "Account deletion failed");
      }
      window.location.href = "/login";
    } catch (err: any) {
      setFeedback({ type: "error", text: err?.message || "Unable to delete account." });
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Protections Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-md border border-line bg-paper p-3 flex items-start gap-2.5">
          <Lock className="size-4 text-accent shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-ink">AES-256-GCM Credential Encryption</p>
            <p className="text-muted mt-0.5">OAuth tokens are encrypted at rest and wiped immediately upon disconnect.</p>
          </div>
        </div>
        <div className="rounded-md border border-line bg-paper p-3 flex items-start gap-2.5">
          <ShieldCheck className="size-4 text-accent shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-ink">Tenant Isolation &amp; Redacted Logs</p>
            <p className="text-muted mt-0.5">All DB queries enforce userId scoping; secrets and mail bodies are stripped from logs.</p>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-md border px-3.5 py-2.5 text-xs ${
            feedback.type === "success"
              ? "border-accent/40 bg-accent/10 text-ink"
              : "border-signal/40 bg-signal/10 text-signal"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Export & Purge Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          size="sm"
          onClick={handleExport}
          disabled={exporting}
          className="gap-1.5"
        >
          {exporting ? <RefreshCw className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {exporting ? "Exporting..." : "Export My Data (JSON)"}
        </Button>

        <Button
          variant="secondary"
          size="sm"
          onClick={handlePurgeData}
          disabled={purging}
          className="gap-1.5 text-caution border-caution/40 hover:bg-caution/10"
        >
          <Trash2 className="size-3.5" />
          {purging ? "Purging..." : "Purge Synced Email Data"}
        </Button>

        <Button
          variant="danger"
          size="sm"
          onClick={() => setShowDeleteConfirm((prev) => !prev)}
          className="gap-1.5 ml-auto"
        >
          <AlertTriangle className="size-3.5" />
          Delete Account
        </Button>
      </div>

      {showDeleteConfirm && (
        <div className="rounded-lg border border-signal/40 bg-signal/5 p-4 space-y-3">
          <p className="text-xs text-signal font-medium">
            Permanent action: This revokes connected Gmail tokens and permanently deletes your emails, AI intelligence, tasks, deadlines, and user profile. Type <strong>DELETE</strong> to confirm.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="Type DELETE to confirm account deletion"
              placeholder="Type DELETE"
              value={confirmDeleteText}
              onChange={(e) => setConfirmDeleteText(e.target.value)}
              className="bg-surface border border-signal/40 rounded px-3 py-1.5 text-xs text-ink focus:outline-none"
            />
            <Button
              variant="danger"
              size="sm"
              disabled={confirmDeleteText !== "DELETE" || deleting}
              onClick={handleDeleteAccount}
            >
              {deleting ? "Deleting..." : "Permanently Delete Account"}
            </Button>
          </div>
        </div>
      )}

      {/* Recent Security Audit Events */}
      <div className="space-y-2 pt-2 border-t border-line">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <History className="size-3.5 text-accent" />
          <span>Recent Security Activity</span>
        </div>
        {auditEvents.length === 0 ? (
          <p className="text-xs text-muted">No recent security events recorded yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line bg-paper text-xs max-h-48 overflow-y-auto">
            {auditEvents.slice(0, 10).map((ev) => (
              <li key={ev.id} className="px-3 py-2 flex items-center justify-between gap-2">
                <span className="font-mono text-ink">{ev.action}</span>
                <span className="text-muted shrink-0">{new Date(ev.at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

