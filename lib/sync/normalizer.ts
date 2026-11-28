import type { ObjectId } from "mongodb";
import type { ProviderRawMessage, ProviderMessageHeader } from "@/lib/providers/types";
import type { EmailDoc } from "@/types/models";

export interface NormalizedEmailInput {
  userId: ObjectId;
  accountId: ObjectId;
  raw: ProviderRawMessage;
}

/**
 * Strips script tags, style sheets, tracking pixels, and converts HTML markup into clean readable text.
 */
export function cleanHtml(html: string): string {
  if (!html) return "";

  let text = html;

  // 1. Remove script, style, head, and noscript blocks
  text = text.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ");
  text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ");
  text = text.replace(/<head\b[^<]*(?:(?!<\/head>)<[^<]*)*<\/head>/gi, " ");
  text = text.replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ");

  // 2. Remove tracking pixels (images with 0 or 1 px width/height)
  text = text.replace(/<img[^>]+(?:width=['"]?[01]['"]?|height=['"]?[01]['"]?)[^>]*>/gi, "");

  // 3. Convert line-breaking block elements to newlines
  text = text.replace(/<(?:br|\/p|\/div|\/tr|\/h[1-6])\s*\/?>/gi, "\n");
  text = text.replace(/<\/td\s*>/gi, "\t");

  // 4. Remove inline formatting tags without adding extra whitespace
  text = text.replace(/<\/?(?:b|strong|i|em|u|s|strike|span|a|font|small|sub|sup)\b[^>]*>/gi, "");

  // 5. Remove any remaining HTML tags
  text = text.replace(/<[^>]+>/g, " ");

  // 6. Decode common HTML entities
  text = text
    .replace(/&nbsp;/gi, " ")
    .replace(/&dollar;/gi, "$")
    .replace(/&#36;/gi, "$")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'");

  // 7. Normalize whitespace
  text = text
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();

  return text;
}

/**
 * Splits email body into the newest message text and quoted reply chain/history.
 */
export function separateQuotedHistory(text: string): { newContent: string; quotedContent: string } {
  if (!text) return { newContent: "", quotedContent: "" };

  const lines = text.split("\n");
  const newLines: string[] = [];
  const quotedLines: string[] = [];
  let isQuoted = false;

  const quoteMarkers = [
    /^On\s.+wrote:$/i,
    /^From:\s.+/i,
    /^-+\s*Original Message\s*-+/i,
    /^_{10,}/,
    /^-{5,}/,
  ];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!isQuoted) {
      if (trimmed.startsWith(">") || quoteMarkers.some((m) => m.test(trimmed))) {
        isQuoted = true;
      }
    }

    if (isQuoted) {
      quotedLines.push(line);
    } else {
      newLines.push(line);
    }
  }

  return {
    newContent: newLines.join("\n").trim(),
    quotedContent: quotedLines.join("\n").trim(),
  };
}

/**
 * Parses email address and optional display name from RFC 2822 header value:
 * "John Doe <john@example.com>" -> { name: "John Doe", address: "john@example.com" }
 */
export function parseAddressHeader(headerValue: string): { name: string | null; address: string } {
  if (!headerValue) return { name: null, address: "" };

  const raw = headerValue.trim();
  const angleMatch = raw.match(/^(.*?)\s*<([^>]+)>\s*$/);
  if (angleMatch) {
    let name = angleMatch[1] ? angleMatch[1].trim() : "";
    if ((name.startsWith('"') && name.endsWith('"')) || (name.startsWith("'") && name.endsWith("'"))) {
      name = name.slice(1, -1).trim();
    }
    const address = angleMatch[2] ? angleMatch[2].trim().toLowerCase() : "";
    return { name: name.length > 0 ? name : null, address };
  }

  const clean = raw.replace(/^["']|["']$/g, "").trim().toLowerCase();
  return { name: null, address: clean };
}

/**
 * Splits a comma-separated recipient list while respecting quotes, then parses each address.
 */
export function parseAddressList(headerValue: string): string[] {
  if (!headerValue) return [];

  // Match comma that is not inside quotes
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < headerValue.length; i++) {
    const char = headerValue[i];
    if (char === '"') {
      inQuotes = !inQuotes;
      current += char;
    } else if (char === "," && !inQuotes) {
      if (current.trim().length > 0) parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim().length > 0) parts.push(current.trim());

  return parts
    .map((item) => parseAddressHeader(item).address)
    .filter((addr) => addr.length > 0);
}

function findHeader(headers: ProviderMessageHeader[], name: string): string {
  const match = headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return match?.value ?? "";
}

/**
 * Normalizes a provider raw message into the application's EmailDoc schema.
 */
export function normalizeEmail(input: NormalizedEmailInput): Omit<EmailDoc, "_id"> {
  const { raw, userId, accountId } = input;

  const fromRaw = findHeader(raw.headers, "From");
  const toRaw = findHeader(raw.headers, "To");
  const ccRaw = findHeader(raw.headers, "Cc");
  const subjectRaw = findHeader(raw.headers, "Subject") || "(No Subject)";
  const dateRaw = findHeader(raw.headers, "Date");

  const from = parseAddressHeader(fromRaw);
  const to = parseAddressList(toRaw);
  const cc = parseAddressList(ccRaw);

  let sentAt: Date;
  if (dateRaw) {
    const parsed = new Date(dateRaw);
    sentAt = isNaN(parsed.getTime()) ? new Date(Number(raw.internalDate)) : parsed;
  } else if (raw.internalDate) {
    sentAt = new Date(Number(raw.internalDate));
  } else {
    sentAt = new Date();
  }

  // Choose clean body text: if bodyText is present, use it; otherwise convert bodyHtml
  let bodyText = raw.bodyText || "";
  if (!bodyText && raw.bodyHtml) {
    bodyText = cleanHtml(raw.bodyHtml);
  }

  const isRead = !raw.labelIds.includes("UNREAD");
  const now = new Date();

  return {
    userId,
    accountId,
    providerMessageId: raw.id,
    threadId: raw.threadId,
    from,
    to,
    cc,
    subject: subjectRaw,
    bodyText,
    hasHtml: !!raw.bodyHtml,
    labels: raw.labelIds,
    isRead,
    hasAttachments: raw.hasAttachments,
    sentAt,
    importedAt: now,
    updatedAt: now,
  };
}
