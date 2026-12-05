"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import {
  Search,
  Mail,
  Paperclip,
  ArrowLeft,
  RefreshCw,
  Plus,
  AlertCircle,
  ArrowUpDown,
  MessageSquare,
  AlertTriangle,
  Sparkles,
} from "lucide-react";
import { Badge, PriorityBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EMAIL_CATEGORIES } from "@/constants";
import type {
  AccountOption,
  InboxEmailItem,
  InboxPagination,
  InboxSortOption,
} from "@/lib/inbox/types";
import { EmailDetail, type EmailDetailData } from "./email-detail";

export type { InboxEmailItem, AccountOption, InboxPagination, InboxSortOption };

interface InboxViewProps {
  initialEmails: InboxEmailItem[];
  initialPagination?: InboxPagination;
  accounts: AccountOption[];
  initialCategory?: string;
  initialAccountId?: string;
  initialEmailId?: string;
}

export function InboxView({
  initialEmails,
  initialPagination = { hasMore: false, nextCursor: null, count: initialEmails.length },
  accounts,
  initialCategory,
  initialAccountId,
  initialEmailId,
}: InboxViewProps) {
  const [emails, setEmails] = useState<InboxEmailItem[]>(initialEmails);
  const [pagination, setPagination] = useState<InboxPagination>(initialPagination);

  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(
    initialEmailId || initialEmails[0]?.id || null
  );
  const [fullDetail, setFullDetail] = useState<EmailDetailData | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Filters & sorting
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || "All");
  const [selectedPriority, setSelectedPriority] = useState<string>("All");
  const [selectedAccount, setSelectedAccount] = useState<string>(initialAccountId || "All");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [sortBy, setSortBy] = useState<InboxSortOption>("date_desc");

  // List loading, error & sync states
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const isFirstRender = useRef(true);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Build API query string
  const buildQueryString = useCallback(
    (cursor?: string | null) => {
      const params = new URLSearchParams();
      params.set("limit", "25");
      params.set("sort", sortBy);
      if (selectedAccount !== "All") params.set("accountId", selectedAccount);
      if (selectedCategory !== "All") params.set("category", selectedCategory);
      if (selectedPriority !== "All") params.set("priority", selectedPriority);
      if (unreadOnly) params.set("unreadOnly", "true");
      if (debouncedQuery) params.set("q", debouncedQuery);
      if (cursor) params.set("cursor", cursor);
      return params.toString();
    },
    [sortBy, selectedAccount, selectedCategory, selectedPriority, unreadOnly, debouncedQuery]
  );

  // Fetch email list from MongoDB-backed API
  const fetchEmails = useCallback(
    async (opts?: { cursor?: string | null; append?: boolean; signal?: AbortSignal }) => {
      const append = opts?.append ?? false;
      if (append) setLoadingMore(true);
      else setLoadingList(true);
      setListError(null);

      try {
        const qs = buildQueryString(opts?.cursor);
        const res = await fetch(`/api/emails?${qs}`, { signal: opts?.signal });
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          throw new Error(errData?.error?.message || "Failed to load emails");
        }
        const data = await res.json();
        const nextEmails: InboxEmailItem[] = data.emails || [];
        const nextPag: InboxPagination = data.pagination || {
          hasMore: false,
          nextCursor: null,
          count: nextEmails.length,
        };

        setEmails((prev) => (append ? [...prev, ...nextEmails] : nextEmails));
        setPagination(nextPag);
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          setListError(err?.message || "Unable to fetch emails. Please try again.");
        }
      } finally {
        if (append) setLoadingMore(false);
        else setLoadingList(false);
      }
    },
    [buildQueryString]
  );

  // Trigger server fetch when filters/search/sort change (skip initial SSR hydration mount)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const controller = new AbortController();
    fetchEmails({ signal: controller.signal });
    return () => controller.abort();
  }, [fetchEmails]);

  // Toggle read/unread state in MongoDB and update UI optimistically
  const handleToggleRead = useCallback(async (id: string, nextIsRead: boolean) => {
    setEmails((prev) => prev.map((e) => (e.id === id ? { ...e, isRead: nextIsRead } : e)));
    setFullDetail((prev) => (prev && prev.id === id ? { ...prev, isRead: nextIsRead } : prev));

    try {
      const res = await fetch(`/api/emails/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isRead: nextIsRead }),
      });
      if (!res.ok) {
        throw new Error("Failed to update read status");
      }
    } catch {
      // Revert optimistic state on failure
      setEmails((prev) => prev.map((e) => (e.id === id ? { ...e, isRead: !nextIsRead } : e)));
      setFullDetail((prev) => (prev && prev.id === id ? { ...prev, isRead: !nextIsRead } : prev));
    }
  }, []);

  // Load full email detail when selected
  const loadEmailDetail = useCallback(
    async (id: string) => {
      setLoadingDetail(true);
      setDetailError(null);
      try {
        const res = await fetch(`/api/emails/${id}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          throw new Error(errData?.error?.message || "Failed to load email details");
        }
        const data = await res.json();
        const detail: EmailDetailData = {
          ...data.email,
          analysis: data.analysis,
          tasks: data.tasks || [],
          deadlines: data.deadlines || [],
        };
        setFullDetail(detail);

        // Automatically mark unread message as read when opened
        if (detail.isRead === false) {
          handleToggleRead(id, true);
        }
      } catch (err: any) {
        setDetailError(err?.message || "Failed to load email details.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [handleToggleRead]
  );

  useEffect(() => {
    if (selectedEmailId) {
      loadEmailDetail(selectedEmailId);
    } else {
      setFullDetail(null);
    }
  }, [selectedEmailId, loadEmailDetail]);

  const handleSelectEmail = (id: string) => {
    if (id === selectedEmailId && fullDetail) {
      return;
    }
    setSelectedEmailId(id);
  };

  // Trigger manual account sync
  const handleSyncNow = async () => {
    const targetAccounts =
      selectedAccount !== "All"
        ? accounts.filter((a) => a.id === selectedAccount)
        : accounts;

    if (targetAccounts.length === 0 || syncing) return;

    setSyncing(true);
    setSyncMessage(null);
    try {
      const results = await Promise.all(
        targetAccounts.map((acc) => fetch(`/api/accounts/${acc.id}/sync`, { method: "POST" }))
      );
      const anyOk = results.some((r) => r.ok);
      if (anyOk) {
        setSyncMessage("Sync job queued. New messages and AI analysis will appear shortly.");
        await fetchEmails();
      } else {
        setSyncMessage("Unable to trigger sync. Check account status in Settings.");
      }
    } catch {
      setSyncMessage("Network error triggering sync.");
    } finally {
      setSyncing(false);
    }
  };

  const clearAllFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setSelectedCategory("All");
    setSelectedPriority("All");
    setSelectedAccount("All");
    setUnreadOnly(false);
    setSortBy("date_desc");
  };

  const hasActiveFilters =
    debouncedQuery.length > 0 ||
    selectedCategory !== "All" ||
    selectedPriority !== "All" ||
    selectedAccount !== "All" ||
    unreadOnly;

  const activeAccountObj =
    selectedAccount !== "All"
      ? accounts.find((a) => a.id === selectedAccount)
      : accounts[0];

  if (accounts.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-line p-10 text-center bg-surface">
        <Mail className="mx-auto size-10 text-muted" />
        <h3 className="mt-3 text-base font-semibold">No Email Accounts Connected</h3>
        <p className="mt-1 text-sm text-muted max-w-md mx-auto">
          Connect your Gmail account in Settings to start importing and analyzing emails with MailMind AI.
        </p>
        <div className="mt-5">
          <Link href="/settings">
            <Button variant="primary" className="gap-2">
              <Plus className="size-4" /> Go to Settings & Connect
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      {/* Sync Status & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted px-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            <span
              className={`size-2 shrink-0 rounded-full ${
                activeAccountObj?.status === "error" || activeAccountObj?.status === "needs_reauth"
                  ? "bg-signal"
                  : activeAccountObj?.status === "syncing"
                  ? "bg-caution animate-pulse"
                  : "bg-accent"
              }`}
            />
            <span className="truncate">
              {accounts.length === 1
                ? accounts[0]?.emailAddress
                : `${accounts.length} connected accounts`}
            </span>
          </span>
          {activeAccountObj?.lastSyncAt && (
            <span>
              • Last synced {new Date(activeAccountObj.lastSyncAt).toLocaleString()}
            </span>
          )}
          {syncMessage && (
            <span className="text-accent font-medium">• {syncMessage}</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => fetchEmails()}
            disabled={loadingList}
            className="h-7 px-2.5 text-xs gap-1.5"
          >
            <RefreshCw className={`size-3 ${loadingList ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleSyncNow}
            disabled={syncing}
            className="h-7 px-2.5 text-xs gap-1.5"
          >
            <Sparkles className={`size-3 ${syncing ? "animate-spin text-accent" : ""}`} />
            {syncing ? "Syncing..." : "Sync Now"}
          </Button>
        </div>
      </div>

      {/* Top Filter & Sort Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-surface p-3 rounded-lg border border-line min-w-0">
        {/* Search Input */}
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted" />
          <input
            type="text"
            aria-label="Search emails"
            placeholder="Search sender, subject, keywords..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setDebouncedQuery(searchInput.trim());
              }
            }}
            className="w-full pl-9 pr-4 py-2 text-sm bg-paper border border-line rounded-md text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
          />
        </div>

        {/* Account, Priority, Sort & Unread Controls */}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {accounts.length > 1 && (
            <select
              aria-label="Filter by account"
              value={selectedAccount}
              onChange={(e) => setSelectedAccount(e.target.value)}
              className="min-w-0 max-w-full text-xs bg-paper border border-line rounded-md px-2.5 py-2 text-ink focus:outline-none h-9"
            >
              <option value="All">All Accounts ({accounts.length})</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.emailAddress}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Filter by priority"
            value={selectedPriority}
            onChange={(e) => setSelectedPriority(e.target.value)}
            className="min-w-0 max-w-full text-xs bg-paper border border-line rounded-md px-2.5 py-2 text-ink focus:outline-none h-9"
          >
            <option value="All">All Priorities</option>
            <option value="High">High Priority (≥70)</option>
            <option value="Medium">Medium Priority</option>
            <option value="Low">Low Priority</option>
          </select>

          <div className="inline-flex min-w-0 max-w-full items-center gap-1 bg-paper border border-line rounded-md px-2 h-9">
            <ArrowUpDown className="size-3.5 shrink-0 text-muted" />
            <select
              aria-label="Sort emails"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as InboxSortOption)}
              className="min-w-0 max-w-full text-xs bg-transparent text-ink focus:outline-none"
            >
              <option value="date_desc">Newest First</option>
              <option value="date_asc">Oldest First</option>
              <option value="importance_desc">Highest Importance</option>
              <option value="importance_asc">Lowest Importance</option>
            </select>
          </div>

          <Button
            size="sm"
            variant={unreadOnly ? "primary" : "secondary"}
            onClick={() => setUnreadOnly((prev) => !prev)}
            className="text-xs h-9"
          >
            {unreadOnly ? "Unread Only" : "All Messages"}
          </Button>
        </div>
      </div>

      {/* Category Pills Bar */}
      <div className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
        <button
          onClick={() => setSelectedCategory("All")}
          className={`px-3 py-1.5 rounded-full font-medium whitespace-nowrap transition-colors ${
            selectedCategory === "All"
              ? "bg-accent text-accent-ink"
              : "bg-surface border border-line text-muted hover:text-ink"
          }`}
        >
          All Categories
        </button>
        {EMAIL_CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-3 py-1.5 rounded-full font-medium whitespace-nowrap transition-colors ${
              selectedCategory === cat
                ? "bg-accent text-accent-ink"
                : "bg-surface border border-line text-muted hover:text-ink"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Error Alert */}
      {listError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-signal/40 bg-signal/10 px-4 py-3 text-xs text-signal"
        >
          <div className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">
            <AlertCircle className="size-4 shrink-0" />
            <span>{listError}</span>
          </div>
          <Button size="sm" variant="secondary" onClick={() => fetchEmails()} className="h-7 text-xs">
            Retry
          </Button>
        </div>
      )}

      {/* Main Two-Pane Split View */}
      <div className="grid min-w-0 grid-cols-1 lg:grid-cols-12 gap-4 items-start min-h-[600px]">
        {/* Email List Column (Left: 5 cols on lg) */}
        <div
          className={`min-w-0 lg:col-span-5 space-y-2 ${
            selectedEmailId ? "hidden lg:block" : "block"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-muted font-medium px-1">
            <span>
              Showing {emails.length} {emails.length === 1 ? "message" : "messages"}
              {pagination.hasMore ? "+" : ""}
            </span>
            {hasActiveFilters && (
              <button
                onClick={clearAllFilters}
                className="text-accent hover:underline font-medium"
              >
                Clear filters
              </button>
            )}
          </div>

          {loadingList ? (
            <div className="divide-y divide-line rounded-lg border border-line bg-surface overflow-hidden">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="p-3.5 space-y-2">
                  <div className="flex justify-between">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-full" />
                </div>
              ))}
            </div>
          ) : emails.length === 0 ? (
            <div className="rounded-lg border border-line bg-surface p-8 text-center space-y-3">
              <Mail className="mx-auto size-8 text-muted opacity-60" />
              {hasActiveFilters ? (
                <>
                  <p className="text-sm font-medium text-ink">No matching emails</p>
                  <p className="text-xs text-muted">
                    No messages matched your current search or filter criteria.
                  </p>
                  <Button size="sm" variant="secondary" onClick={clearAllFilters}>
                    Clear all filters
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-ink">Your inbox is empty</p>
                  <p className="text-xs text-muted">
                    Sync your connected email account to fetch messages and run AI analysis.
                  </p>
                  <Button size="sm" variant="primary" onClick={handleSyncNow} disabled={syncing}>
                    {syncing ? "Syncing..." : "Sync Inbox Now"}
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="min-w-0 space-y-3">
              <div className="min-w-0 divide-y divide-line rounded-lg border border-line bg-surface overflow-hidden max-h-[750px] overflow-y-auto">
                {emails.map((item) => {
                  const isSelected = item.id === selectedEmailId;
                  const isSpam =
                    item.analysis?.category === "Spam" ||
                    (item.analysis?.spamProbability !== null &&
                      item.analysis?.spamProbability !== undefined &&
                      item.analysis.spamProbability >= 0.7);

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectEmail(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectEmail(item.id);
                        }
                      }}
                      className={`min-w-0 overflow-hidden p-3.5 cursor-pointer transition-colors hover:bg-paper/80 focus:outline-none focus:bg-paper/80 ${
                        isSelected ? "bg-accent/10 border-l-4 border-l-accent" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {!item.isRead && (
                            <span className="size-2 rounded-full bg-accent shrink-0" />
                          )}
                          <p
                            className={`text-xs truncate ${
                              !item.isRead ? "font-bold text-ink" : "font-medium text-ink/80"
                            }`}
                          >
                            {item.from.name || item.from.address}
                          </p>
                        </div>
                        <span className="text-[11px] text-muted shrink-0">
                          {new Date(item.sentAt).toLocaleDateString()}
                        </span>
                      </div>

                      <p
                        className={`text-sm truncate mt-1 ${
                          !item.isRead ? "font-semibold text-ink" : "text-ink/90"
                        }`}
                      >
                        {item.subject || "(No Subject)"}
                      </p>

                      <p className="text-xs text-muted line-clamp-2 mt-1 leading-relaxed [overflow-wrap:anywhere]">
                        {item.analysis?.summary || item.snippet}
                      </p>

                      {/* Metadata & AI Badges */}
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {item.analysis?.category && (
                          <Badge tone="accent" className="text-[10px] py-0">
                            {item.analysis.category}
                          </Badge>
                        )}
                        {item.analysis?.priority && (
                          <span className="text-[10px]">
                            <PriorityBadge priority={item.analysis.priority} />
                          </span>
                        )}
                        {item.analysis?.importanceScore !== null &&
                          item.analysis?.importanceScore !== undefined && (
                            <span className="text-[10px] text-muted font-mono">
                              {item.analysis.importanceScore} pts
                            </span>
                          )}
                        {item.analysis?.replyRequired === "yes" && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[10px] text-caution font-medium"
                            title="Reply requested"
                          >
                            <MessageSquare className="size-2.5" /> Reply
                          </span>
                        )}
                        {isSpam && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[10px] text-signal font-medium"
                            title="Spam/phishing risk"
                          >
                            <AlertTriangle className="size-2.5" /> Risk
                          </span>
                        )}
                        {item.hasAttachments && (
                          <Paperclip className="size-3 text-muted ml-auto" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {pagination.hasMore && (
                <div className="flex justify-center pt-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => fetchEmails({ cursor: pagination.nextCursor, append: true })}
                    disabled={loadingMore}
                    className="w-full text-xs"
                  >
                    {loadingMore ? (
                      <>
                        <RefreshCw className="size-3.5 animate-spin" /> Loading more...
                      </>
                    ) : (
                      "Load more messages"
                    )}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Email Detail Column (Right: 7 cols on lg) */}
        <div
          className={`min-w-0 lg:col-span-7 ${
            !selectedEmailId ? "hidden lg:block" : "block"
          }`}
        >
          {/* Mobile Back Button */}
          {selectedEmailId && (
            <div className="lg:hidden mb-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedEmailId(null)}
                className="gap-1.5 text-xs"
              >
                <ArrowLeft className="size-3.5" /> Back to email list
              </Button>
            </div>
          )}

          {loadingDetail ? (
            <div className="p-6 rounded-lg border border-line bg-surface space-y-4">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-48 w-full" />
            </div>
          ) : detailError ? (
            <div
              role="alert"
              className="rounded-lg border border-signal/40 bg-signal/10 p-6 text-center space-y-3 text-signal"
            >
              <AlertCircle className="mx-auto size-8" />
              <p className="text-sm font-medium">{detailError}</p>
              {selectedEmailId && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => loadEmailDetail(selectedEmailId)}
                >
                  Retry
                </Button>
              )}
            </div>
          ) : fullDetail ? (
            <EmailDetail
              email={fullDetail}
              onRefresh={() => loadEmailDetail(fullDetail.id)}
              onToggleRead={handleToggleRead}
            />
          ) : (
            <div className="hidden lg:flex flex-col items-center justify-center p-20 rounded-lg border border-dashed border-line text-muted bg-surface/50">
              <Mail className="size-10 mb-2 opacity-40" />
              <p className="text-sm font-medium">Select an email to view intelligence</p>
              <p className="text-xs text-muted mt-1">
                AI categorizations, summaries, deadlines, and action items will appear here.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
