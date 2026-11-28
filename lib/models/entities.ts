import type { ExtractedEntity } from "./types";

export type { ExtractedEntity };

const KNOWN_ORGS = [
  "Google", "Microsoft", "Apple", "Amazon", "Meta", "Netflix",
  "OpenAI", "Anthropic", "GitHub", "Vercel", "Stripe", "PayPal",
  "Salesforce", "LinkedIn", "MongoDB", "Slack", "Zoom", "Uber",
  "Harvard", "MIT", "Stanford", "University", "College", "Bank",
];

const ORG_SUFFIXES = /\b([A-Z][A-Za-z0-9&]+(?:\s+[A-Z][A-Za-z0-9&]+)*\s+(?:Inc|LLC|Ltd|Corp|Corporation|Technologies|Capital|Holdings|Labs|Foundation))\b/g;

/**
 * Extracts entities (monetary amounts, organizations, URLs, email addresses, phone numbers) from text.
 */
export function extractEntities(text: string = ""): ExtractedEntity[] {
  if (!text || typeof text !== "string" || text.trim().length === 0) {
    return [];
  }

  const entities: ExtractedEntity[] = [];
  const occupiedSpans: { start: number; end: number }[] = [];

  function isOverlapping(start: number, end: number): boolean {
    return occupiedSpans.some((span) => Math.max(start, span.start) < Math.min(end, span.end));
  }

  function addEntity(entity: ExtractedEntity) {
    if (!isOverlapping(entity.start, entity.end)) {
      occupiedSpans.push({ start: entity.start, end: entity.end });
      entities.push(entity);
    }
  }

  let match: RegExpExecArray | null;

  // 1. Monetary amounts: $1,200.50, €50, £100, USD 400
  const moneyRegex = /(?:\$|€|£|\bUSD\s*|\bEUR\s*|\bGBP\s*)\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\b/gi;
  while ((match = moneyRegex.exec(text)) !== null) {
    addEntity({
      type: "money",
      text: match[0].trim(),
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  // 2. URLs
  const urlRegex = /https?:\/\/[^\s<>"]+/gi;
  while ((match = urlRegex.exec(text)) !== null) {
    addEntity({
      type: "url",
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  // 3. Email addresses
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
  while ((match = emailRegex.exec(text)) !== null) {
    addEntity({
      type: "person",
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  // 4. Phone numbers (e.g. +1-800-555-0199, (555) 123-4567, 555-123-4567)
  const phoneRegex = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g;
  while ((match = phoneRegex.exec(text)) !== null) {
    addEntity({
      type: "phone",
      text: match[0].trim(),
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  // 5. Explicit Organization names with legal suffixes
  while ((match = ORG_SUFFIXES.exec(text)) !== null) {
    addEntity({
      type: "organization",
      text: match[0].trim(),
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  // 6. Known organizations
  for (const org of KNOWN_ORGS) {
    const orgRegex = new RegExp(`\\b${org}\\b`, "g");
    while ((match = orgRegex.exec(text)) !== null) {
      addEntity({
        type: "organization",
        text: match[0],
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  return entities;
}

export async function run(input: { text: string }): Promise<ExtractedEntity[]> {
  return extractEntities(input.text);
}
