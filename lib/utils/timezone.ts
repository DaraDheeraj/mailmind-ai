/**
 * Timezone validation and formatting utilities for deadline & task scheduling.
 */

export function isValidTimezone(tz: string): boolean {
  if (!tz || typeof tz !== "string") return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(tz?: string | null): string {
  if (tz && isValidTimezone(tz)) {
    return tz.trim();
  }
  return "UTC";
}

export function formatDateInTimezone(date: Date | string, timezone: string = "UTC"): string {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return "Invalid date";

  const safeTz = normalizeTimezone(timezone);
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function isItemOverdue(
  dueAt: Date | string | null | undefined,
  status: string,
  now: Date = new Date()
): boolean {
  if (!dueAt) return false;
  if (status === "done" || status === "dismissed") return false;
  const due = dueAt instanceof Date ? dueAt : new Date(dueAt);
  if (isNaN(due.getTime())) return false;
  return due.getTime() < now.getTime();
}

