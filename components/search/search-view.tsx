"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Search, Sparkles, RefreshCw, ExternalLink, AlertCircle, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EMAIL_CATEGORIES, type EmailCategory } from "@/constants";

interface SearchResultItem {
  chunkId: string;
  emailId: string;
  score: number;
  text: string;
  category: EmailCategory | null;
  sentAt: string;
  subject?: string;
  from?: { name: string | null; address: string };
}

export function SearchView() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("All");
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [indexStats, setIndexStats] = useState<{ totalEmails: number; indexedChunks: number } | null>(null);
  const [reindexing, setReindexing] = useState(false);
  const [reindexMsg, setReindexMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/search/reindex")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.totalEmails === "number") {
          setIndexStats(data);
        }
      })
      .catch(() => {});
  }, []);

  const handleSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q || loading) return;

    setLoading(true);
    setSearched(true);
    setError(null);

    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          limit: 15,
          category: category !== "All" ? category : undefined,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error?.message || "Semantic search failed");
      }

      const data = await res.json();
      setResults(data.results || []);
    } catch (err: any) {
      setResults([]);
      setError(err?.message || "Unable to reach semantic search service.");
    } finally {
      setLoading(false);
    }
  };

  const handleReindex = async () => {
    if (reindexing) return;
    setReindexing(true);
    setReindexMsg(null);
    try {
      const res = await fetch("/api/search/reindex", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setReindexMsg(
          data.indexedEmails > 0
            ? `Indexed ${data.indexedEmails} emails (${data.totalChunks} chunks).`
            : "All synced emails are already indexed."
        );
        const statsRes = await fetch("/api/search/reindex");
        if (statsRes.ok) setIndexStats(await statsRes.json());
      } else {
        setReindexMsg("Failed to reindex emails.");
      }
    } catch {
      setReindexMsg("Network error while indexing emails.");
    } finally {
      setReindexing(false);
    }
  };

  const SAMPLE_QUERIES = [
    "When is my interview?",
    "Find internship emails",
    "software subscription invoice",
    "assignment due date",
  ];

  return (
    <div className="space-y-6">
      {/* Index Coverage & Backfill Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted px-1">
        <div className="flex items-center gap-2">
          <Database className="size-3.5 text-accent" />
          {indexStats ? (
            <span>
              {indexStats.indexedChunks} semantic chunks indexed across {indexStats.totalEmails} emails
            </span>
          ) : (
            <span>MongoDB Atlas Vector Search (384-d)</span>
          )}
          {reindexMsg && <span className="text-accent font-medium">• {reindexMsg}</span>}
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={handleReindex}
          disabled={reindexing}
          className="h-7 px-2.5 text-xs gap-1.5"
        >
          <RefreshCw className={`size-3 ${reindexing ? "animate-spin" : ""}`} />
          {reindexing ? "Indexing..." : "Index Missing Emails"}
        </Button>
      </div>

      {/* Search Input Card */}
      <div className="bg-surface rounded-lg border border-line p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted" />
            <input
              type="text"
              aria-label="Semantic search query"
              placeholder="Search by meaning or question (e.g. 'When is my interview?', 'Find internship emails')..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              className="w-full pl-10 pr-4 py-2.5 bg-paper border border-line rounded-md text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          <select
            aria-label="Filter search by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="text-xs bg-paper border border-line rounded-md px-3 py-2.5 text-ink focus:outline-none"
          >
            <option value="All">All Categories</option>
            {EMAIL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <Button
            onClick={() => handleSearch()}
            disabled={loading || !query.trim()}
            variant="primary"
            className="gap-2 h-10 px-5 text-sm"
          >
            {loading ? <RefreshCw className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            Semantic Search
          </Button>
        </div>

        {/* Suggestion Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-muted">Try queries:</span>
          {SAMPLE_QUERIES.map((sq, i) => (
            <button
              key={i}
              onClick={() => {
                setQuery(sq);
                handleSearch(sq);
              }}
              className="text-xs bg-paper border border-line px-2.5 py-1 rounded-full text-muted hover:text-ink hover:border-accent/40 transition-colors"
            >
              &ldquo;{sq}&rdquo;
            </button>
          ))}
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-signal/40 bg-signal/10 px-4 py-3 text-xs text-signal"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button size="sm" variant="secondary" onClick={() => handleSearch()} className="h-7 text-xs">
            Retry
          </Button>
        </div>
      )}

      {/* Results Area */}
      <div className="space-y-3">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="p-4 rounded-lg border border-line bg-surface space-y-2">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-16 w-full" />
              </div>
            ))}
          </div>
        ) : searched && results.length === 0 && !error ? (
          <div className="rounded-lg border border-line bg-surface p-12 text-center space-y-3 text-sm text-muted">
            <p>
              No emails semantically matched &ldquo;{query}&rdquo;. Try broadening your query or checking category filters.
            </p>
            {indexStats && indexStats.totalEmails > 0 && indexStats.indexedChunks === 0 && (
              <Button size="sm" variant="primary" onClick={handleReindex} disabled={reindexing}>
                {reindexing ? "Indexing Emails..." : "Index Your Synced Emails First"}
              </Button>
            )}
          </div>
        ) : (
          results.map((res) => {
            const matchPercentage = Math.round(res.score * 100);
            return (
              <div
                key={res.chunkId}
                className="p-4 rounded-lg border border-line bg-surface hover:border-accent/40 transition-colors space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-ink truncate">
                      {res.subject || "Untitled Email"}
                    </h3>
                    <p className="text-xs text-muted mt-0.5 truncate">
                      {res.from?.name ? `${res.from.name} <${res.from.address}>` : res.from?.address}{" "}
                      • {new Date(res.sentAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {res.category && <Badge tone="accent">{res.category}</Badge>}
                    <span className="text-xs font-mono font-medium px-2 py-0.5 rounded bg-accent/10 text-accent">
                      {matchPercentage}% Match
                    </span>
                  </div>
                </div>

                <p className="text-xs text-ink/80 leading-relaxed bg-paper p-3 rounded border border-line">
                  {res.text}
                </p>

                <div className="flex justify-end pt-1">
                  <Link
                    href={`/inbox/${res.emailId}`}
                    className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline"
                  >
                    <span>View Email &amp; AI Analysis</span>
                    <ExternalLink className="size-3" />
                  </Link>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
