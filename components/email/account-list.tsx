"use client";

import { useState } from "react";
import { Mail, CheckCircle2, AlertCircle, RefreshCw, PowerOff, ShieldCheck, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface AccountItem {
  id: string;
  provider: "gmail" | "outlook" | "yahoo" | "zoho" | "icloud" | "imap";
  emailAddress: string;
  authType: "oauth" | "app_password";
  status: "connected" | "needs_reauth" | "syncing" | "error" | "disconnected";
  syncEnabled: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
}

interface AccountListProps {
  initialAccounts: AccountItem[];
  notice?: { type: "success" | "error"; message: string } | null;
}

export function AccountList({ initialAccounts, notice }: AccountListProps) {
  const [accounts, setAccounts] = useState<AccountItem[]>(initialAccounts);
  const [connecting, setConnecting] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [banner, setBanner] = useState(notice);

  const handleConnectGmail = async () => {
    try {
      setConnecting(true);
      const res = await fetch("/api/accounts/gmail/connect", { method: "POST" });
      const data = await res.json();
      if (data.authUrl) {
        window.location.href = data.authUrl;
      } else {
        setBanner({ type: "error", message: data.error?.message || "Failed to start Google connection" });
        setConnecting(false);
      }
    } catch {
      setBanner({ type: "error", message: "Failed to connect to Google service" });
      setConnecting(false);
    }
  };

  const handleDisconnect = async (accountId: string, email: string) => {
    if (!confirm(`Are you sure you want to disconnect ${email}? Future syncing will be stopped.`)) {
      return;
    }
    try {
      setActionLoading(accountId);
      const res = await fetch(`/api/accounts/${accountId}`, { method: "DELETE" });
      if (res.ok) {
        setAccounts((prev) => prev.filter((a) => a.id !== accountId));
        setBanner({ type: "success", message: `Disconnected ${email}` });
      } else {
        const data = await res.json();
        setBanner({ type: "error", message: data.error?.message || "Failed to disconnect" });
      }
    } catch {
      setBanner({ type: "error", message: "Network error disconnecting account" });
    } finally {
      setActionLoading(null);
    }
  };

  const renderStatusBadge = (status: AccountItem["status"]) => {
    switch (status) {
      case "connected":
        return <Badge tone="accent">Connected</Badge>;
      case "syncing":
        return <Badge tone="neutral">Syncing...</Badge>;
      case "needs_reauth":
        return <Badge tone="caution">Needs Reauth</Badge>;
      case "error":
        return <Badge tone="signal">Sync Error</Badge>;
      case "disconnected":
        return <Badge tone="neutral">Disconnected</Badge>;
    }
  };

  const activeAccounts = accounts.filter((a) => a.status !== "disconnected");

  return (
    <div className="space-y-4">
      {banner && (
        <div
          className={`flex items-center gap-3 rounded-md border p-3.5 text-sm ${
            banner.type === "success"
              ? "border-accent/40 bg-accent/10 text-ink"
              : "border-signal/40 bg-signal/10 text-signal"
          }`}
        >
          {banner.type === "success" ? <CheckCircle2 className="size-4 shrink-0 text-accent" /> : <AlertCircle className="size-4 shrink-0" />}
          <p className="flex-1">{banner.message}</p>
          <button onClick={() => setBanner(null)} className="text-xs underline opacity-80 hover:opacity-100">
            Dismiss
          </button>
        </div>
      )}

      {activeAccounts.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line p-6 text-center">
          <Mail className="mx-auto size-8 text-muted" />
          <h3 className="mt-2 text-sm font-medium">No email accounts connected</h3>
          <p className="mt-1 text-xs text-muted">
            Connect your Gmail account to start importing and analyzing emails with AI.
          </p>
          <div className="mt-4">
            <Button onClick={handleConnectGmail} disabled={connecting} variant="primary">
              {connecting ? <RefreshCw className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Connect Gmail Account
            </Button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-line rounded-md border border-line">
          {activeAccounts.map((account) => (
            <div key={account.id} className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 gap-4">
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent font-semibold text-sm">
                  {account.provider === "gmail" ? "G" : "M"}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold">{account.emailAddress}</p>
                    {renderStatusBadge(account.status)}
                  </div>
                  <div className="flex items-center gap-2 mt-1 text-xs text-muted">
                    <span className="capitalize">{account.provider} API</span>
                    <span>•</span>
                    <span>
                      {account.lastSyncAt
                        ? `Last synced: ${new Date(account.lastSyncAt).toLocaleString()}`
                        : "Initial sync pending"}
                    </span>
                  </div>
                  {account.lastError && (
                    <p className="mt-1 text-xs text-signal">{account.lastError}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                {account.status === "needs_reauth" && (
                  <Button variant="secondary" size="sm" onClick={handleConnectGmail}>
                    <RefreshCw className="size-3.5" /> Reconnect
                  </Button>
                )}
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => handleDisconnect(account.id, account.emailAddress)}
                  disabled={actionLoading === account.id}
                >
                  <PowerOff className="size-3.5" />
                  {actionLoading === account.id ? "Disconnecting..." : "Disconnect"}
                </Button>
              </div>
            </div>
          ))}

          <div className="p-4 bg-ink/5 flex justify-between items-center">
            <div className="flex items-center gap-2 text-xs text-muted">
              <ShieldCheck className="size-4 text-accent" />
              <span>OAuth credentials stored securely with AES-256-GCM encryption.</span>
            </div>
            <Button onClick={handleConnectGmail} disabled={connecting} variant="secondary" size="sm">
              {connecting ? <RefreshCw className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              Add Another Account
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
