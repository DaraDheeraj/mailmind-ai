import type { SentimentAnalysisResult } from "./types";

export type { SentimentAnalysisResult };

const POSITIVE_TERMS = [
  "great", "excellent", "pleased", "thank you", "thanks", "congratulations",
  "awesome", "good", "happy", "excited", "appreciated", "wonderful",
  "delighted", "welcome", "best regards", "success", "approved", "glad",
];

const NEGATIVE_TERMS = [
  "urgent", "error", "failed", "rejected", "problem", "issue", "delay",
  "disappointed", "unacceptable", "overdue", "warning", "cancellation",
  "violation", "breach", "complaint", "dispute", "suspended", "loss", "bad",
];

const REPLY_NEEDED_PATTERNS = [
  /\?/, // Any explicit question mark
  /\blet\s+me\s+know\b/i,
  /\bplease\s+(?:reply|respond|confirm|clarify)\b/i,
  /\brsvp\b/i,
  /\bwhat\s+(?:do\s+you\s+think|are\s+your\s+thoughts)\b/i,
  /\bwaiting\s+for\s+your\s+(?:response|reply)\b/i,
  /\bcould\s+you\s+please\b/i,
  /\bcan\s+we\s+meet\b/i,
  /\blooking\s+forward\s+to\s+hearing\s+from\s+you\b/i,
];

/**
 * Performs sentiment analysis and reply-needed detection on email text.
 */
export function analyzeSentimentAndReply(text: string = ""): SentimentAnalysisResult {
  if (!text || typeof text !== "string" || text.trim().length === 0) {
    return {
      sentiment: "neutral",
      score: 0,
      replyRequired: "no",
    };
  }

  const lower = text.toLowerCase();

  let posCount = 0;
  for (const term of POSITIVE_TERMS) {
    if (term.includes(" ")) {
      if (lower.includes(term)) posCount++;
    } else {
      const reg = new RegExp(`\\b${term}\\b`, "g");
      const m = lower.match(reg);
      if (m) posCount += m.length;
    }
  }

  let negCount = 0;
  for (const term of NEGATIVE_TERMS) {
    if (term.includes(" ")) {
      if (lower.includes(term)) negCount++;
    } else {
      const reg = new RegExp(`\\b${term}\\b`, "g");
      const m = lower.match(reg);
      if (m) negCount += m.length;
    }
  }

  const netScore = posCount - negCount;
  let sentiment: "positive" | "neutral" | "negative" = "neutral";
  if (netScore > 0) sentiment = "positive";
  else if (netScore < 0) sentiment = "negative";

  // Reply required detection
  let replyRequired: "yes" | "no" | "uncertain" = "no";
  for (const pattern of REPLY_NEEDED_PATTERNS) {
    if (pattern.test(text)) {
      replyRequired = "yes";
      break;
    }
  }

  return {
    sentiment,
    score: netScore,
    replyRequired,
  };
}

export async function run(input: { text: string }): Promise<SentimentAnalysisResult> {
  return analyzeSentimentAndReply(input.text);
}
