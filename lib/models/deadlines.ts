import type { ExtractedDeadline } from "./types";

export type { ExtractedDeadline };

const MONTH_NAMES: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * Extracts candidate deadlines and normalized dates from email subject and body.
 * Relative dates (e.g. 'tomorrow', 'next Friday') are resolved relative to referenceDate (sentAt).
 */
export function extractDeadlines(
  text: string = "",
  referenceDate: Date = new Date(),
  timezone: string = "UTC"
): ExtractedDeadline[] {
  if (!text || typeof text !== "string" || text.trim().length === 0) {
    return [];
  }

  const deadlines: ExtractedDeadline[] = [];
  const lower = text.toLowerCase();
  const validRefDate = referenceDate instanceof Date && !isNaN(referenceDate.getTime()) ? referenceDate : new Date();

  // Pattern 1: Explicit month and day: "November 15", "15 Nov 2026", "Nov 15th"
  const monthRegex = /\b(?:due\s+(?:on|by)\s+|by\s+|deadline\s+is\s+|before\s+|until\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\b/gi;
  let match: RegExpExecArray | null;

  while ((match = monthRegex.exec(text)) !== null) {
    const rawMonth = match[1];
    const rawDay = match[2];
    if (!rawMonth || !rawDay) continue;

    const monthStr = rawMonth.toLowerCase();
    const day = parseInt(rawDay, 10);
    const year = match[3] ? parseInt(match[3], 10) : validRefDate.getFullYear();
    const month = MONTH_NAMES[monthStr];

    if (month !== undefined && day >= 1 && day <= 31) {
      const parsedDate = new Date(Date.UTC(year, month, day, 17, 0, 0));
      if (!isNaN(parsedDate.getTime())) {
        const phrase = match[0];
        const hasDeadlineContext = /due|by|before|deadline|submit|until/i.test(phrase);

        deadlines.push({
          title: `Deadline: ${phrase.trim()}`,
          dueAt: parsedDate,
          timezone,
          originalPhrase: phrase.trim(),
          confidence: hasDeadlineContext ? 0.9 : 0.7,
        });
      }
    }
  }

  // Pattern 2: ISO dates: YYYY-MM-DD
  const isoRegex = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  while ((match = isoRegex.exec(text)) !== null) {
    const yStr = match[1];
    const mStr = match[2];
    const dStr = match[3];
    if (!yStr || !mStr || !dStr) continue;

    const year = parseInt(yStr, 10);
    const month = parseInt(mStr, 10) - 1;
    const day = parseInt(dStr, 10);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      const parsedDate = new Date(Date.UTC(year, month, day, 17, 0, 0));
      if (!isNaN(parsedDate.getTime())) {
        deadlines.push({
          title: `Date: ${match[0]}`,
          dueAt: parsedDate,
          timezone,
          originalPhrase: match[0],
          confidence: 0.8,
        });
      }
    }
  }

  // Pattern 3: Relative days: "tomorrow", "today"
  if (/\b(?:due\s+)?tomorrow\b/i.test(lower)) {
    const tomorrow = new Date(validRefDate);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(17, 0, 0, 0);
    deadlines.push({
      title: "Action due tomorrow",
      dueAt: tomorrow,
      timezone,
      originalPhrase: "tomorrow",
      confidence: 0.85,
    });
  }

  if (/\b(?:due\s+)?today\b/i.test(lower)) {
    const today = new Date(validRefDate);
    today.setHours(17, 0, 0, 0);
    deadlines.push({
      title: "Action due today",
      dueAt: today,
      timezone,
      originalPhrase: "today",
      confidence: 0.85,
    });
  }

  // Pattern 4: Weekdays: "by Friday", "next Monday"
  for (let i = 0; i < DAY_NAMES.length; i++) {
    const dayName = DAY_NAMES[i];
    if (!dayName) continue;

    const phrasePattern = new RegExp(`\\b(?:by|before|on|next)\\s+${dayName}\\b`, "i");
    const m = lower.match(phrasePattern);
    if (m) {
      const currentDay = validRefDate.getDay();
      let daysAhead = i - currentDay;
      if (daysAhead <= 0) daysAhead += 7; // Next occurrence

      const targetDate = new Date(validRefDate);
      targetDate.setDate(targetDate.getDate() + daysAhead);
      targetDate.setHours(17, 0, 0, 0);

      deadlines.push({
        title: `Due by ${dayName.charAt(0).toUpperCase() + dayName.slice(1)}`,
        dueAt: targetDate,
        timezone,
        originalPhrase: m[0],
        confidence: 0.82,
      });
      break; // Only capture the primary weekday deadline
    }
  }

  return deadlines;
}

export async function run(input: {
  text: string;
  referenceDate?: Date;
  timezone?: string;
}): Promise<ExtractedDeadline[]> {
  return extractDeadlines(input.text, input.referenceDate, input.timezone);
}
