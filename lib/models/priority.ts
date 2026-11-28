import type { EmailCategory, PriorityLevel } from "@/constants";
import { PRIORITY_THRESHOLDS } from "@/constants";
import type { PriorityScoreResult } from "./types";

export type { PriorityScoreResult };

const URGENCY_WORDS = [
  "urgent", "asap", "immediate", "critical", "crucial", "vital",
  "emergency", "attention required", "time-sensitive", "final notice",
  "action required", "expedite", "high priority",
];

export function calculatePriority(
  subject: string = "",
  bodyText: string = "",
  category: EmailCategory = "General",
  hasDeadlines: boolean = false,
  hasTasks: boolean = false,
  replyRequired: boolean = false,
  spamProbability: number = 0
): PriorityScoreResult {
  const safeSubject = typeof subject === "string" ? subject : "";
  const safeBody = typeof bodyText === "string" ? bodyText : "";
  const text = `${safeSubject} ${safeBody}`.toLowerCase();

  let score = 50; // Neutral baseline
  const reasons: string[] = [];

  // If marked as spam or high spam probability, strongly demote to low priority
  if (category === "Spam" || spamProbability >= 0.7) {
    score = 5;
    reasons.push("Identified as unsolicited spam or security risk");
    return { score, priority: "Low", reasons };
  }

  // 1. Category-specific adjustment
  switch (category) {
    case "Important":
      score += 25;
      reasons.push("Classified as Important");
      break;
    case "Deadlines":
      score += 20;
      reasons.push("Contains explicit time deadline");
      break;
    case "Jobs & Career":
      score += 15;
      reasons.push("Job or career opportunity");
      break;
    case "Finance":
      score += 10;
      reasons.push("Financial or billing notification");
      break;
    case "Promotions":
      score -= 30;
      reasons.push("Promotional marketing content");
      break;
    case "General":
    case "Personal":
    case "Education":
    case "Meetings":
      break;
  }

  // 2. Urgency language
  let urgencyMatches = 0;
  for (const w of URGENCY_WORDS) {
    if (text.includes(w)) urgencyMatches++;
  }
  if (urgencyMatches > 0) {
    const boost = Math.min(urgencyMatches * 10, 25);
    score += boost;
    reasons.push("High urgency terminology detected");
  }

  // 3. Extracted deadlines & tasks
  if (hasDeadlines) {
    score += 15;
    reasons.push("Upcoming deadline identified");
  }
  if (hasTasks) {
    score += 10;
    reasons.push("Action items require attention");
  }
  if (replyRequired) {
    score += 10;
    reasons.push("Response or decision requested");
  }

  // 4. Marketing signals
  if (text.includes("unsubscribe") || text.includes("view in browser")) {
    score -= 20;
    reasons.push("Contains newsletter / bulk mailing footer");
  }

  // Clamp score between 0 and 100
  score = Math.max(0, Math.min(100, Math.round(score)));

  let priority: PriorityLevel = "Low";
  if (score >= PRIORITY_THRESHOLDS.high) {
    priority = "High";
  } else if (score >= PRIORITY_THRESHOLDS.medium) {
    priority = "Medium";
  }

  return {
    score,
    priority,
    reasons,
  };
}

export async function run(input: {
  subject: string;
  bodyText: string;
  category: EmailCategory;
  hasDeadlines: boolean;
  hasTasks: boolean;
  replyRequired: boolean;
  spamProbability?: number;
}): Promise<PriorityScoreResult> {
  return calculatePriority(
    input.subject,
    input.bodyText,
    input.category,
    input.hasDeadlines,
    input.hasTasks,
    input.replyRequired,
    input.spamProbability
  );
}
