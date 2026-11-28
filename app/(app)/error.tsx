"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div role="alert" className="rounded-lg border border-signal/40 bg-surface p-6 space-y-3">
      <h1 className="text-lg font-semibold text-ink">Something went wrong</h1>
      <p className="text-sm text-muted">
        This page encountered an unexpected error. Your synced data and account settings remain safe.
        {error.digest ? ` Reference ID: ${error.digest}` : ""}
      </p>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button onClick={reset}>Try again</Button>
        <Link href="/dashboard">
          <Button variant="secondary">Return to Overview</Button>
        </Link>
      </div>
    </div>
  );
}
