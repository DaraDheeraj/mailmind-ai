export const EMAIL_CATEGORIES = [
  "Important",
  "Deadlines",
  "Jobs & Career",
  "Education",
  "Meetings",
  "Promotions",
  "Personal",
  "Finance",
  "Spam",
  "General",
] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export const PRIORITY_LEVELS = ["High", "Medium", "Low"] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

/** Initial proposal from the roadmap; must be calibrated on labeled data (Phase 4). */
export const PRIORITY_THRESHOLDS = { high: 70, medium: 35 } as const;

export const PROVIDERS = ["gmail", "outlook", "yahoo", "zoho", "icloud", "imap"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const APP_NAME = "MailMind AI";
export const EMBEDDING_DIMENSIONS = 384; // all-MiniLM-L6-v2

export const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: "layout-dashboard" },
  { href: "/inbox", label: "Unified inbox", icon: "inbox" },
  { href: "/categories", label: "Categories", icon: "layers" },
  { href: "/search", label: "Search", icon: "search" },
  { href: "/chat", label: "Assistant", icon: "message-square" },
  { href: "/tasks", label: "Tasks & deadlines", icon: "list-checks" },
  { href: "/settings", label: "Settings", icon: "settings" },
] as const;
