import type { EmailCategory } from "@/constants";
import type { ClassificationResult } from "./types";

export type { ClassificationResult };

const CATEGORY_KEYWORDS: Record<EmailCategory, { words: string[]; weight: number }> = {
  "Jobs & Career": {
    words: [
      "interview", "resume", "cv", "recruiter", "job", "career", "hiring",
      "position", "offer letter", "applicant", "application status", "screening call",
      "talent acquisition", "salary", "compensation", "linkedin", "greenhouse", "lever",
    ],
    weight: 1.3,
  },
  Finance: {
    words: [
      "invoice", "receipt", "payment", "transaction", "statement", "billing",
      "bank", "credit card", "debit card", "payroll", "expense", "transfer",
      "balance", "tax", "wire", "subscription renewal", "order confirmation",
      "paid", "amount due", "charges",
    ],
    weight: 1.25,
  },
  Education: {
    words: [
      "assignment", "syllabus", "course", "lecture", "professor", "exam",
      "quiz", "grades", "university", "college", "homework", "submission",
      "semester", "curriculum", "campus", "academic", "class schedule",
    ],
    weight: 1.2,
  },
  Meetings: {
    words: [
      "meeting", "zoom", "google meet", "calendar", "invite", "call",
      "schedule", "reschedule", "sync", "agenda", "conference", "huddle",
      "dial-in", "teams meeting", "webinar",
    ],
    weight: 1.15,
  },
  Deadlines: {
    words: [
      "deadline", "due date", "due by", "submit before", "cutoff", "cut-off",
      "expiration", "expires on", "final notice", "last day to", "action needed by",
    ],
    weight: 1.3,
  },
  Promotions: {
    words: [
      "discount", "% off", "sale", "coupon", "promo", "deal", "limited time",
      "free shipping", "shop now", "unsubscribe", "exclusive offer", "newsletter",
      "save up to", "special offer", "clearance", "flash sale",
    ],
    weight: 1.1,
  },
  Important: {
    words: [
      "urgent", "action required", "critical", "immediate attention", "security alert",
      "password reset", "verification code", "fraud alert", "account suspended",
      "confirmation code", "two-factor", "2fa",
    ],
    weight: 1.35,
  },
  Spam: {
    words: [
      "you have won", "lottery", "claim your prize", "wire money", "crypto investment",
      "guaranteed returns", "beneficiary", "inherited funds", "act now or account deleted",
      "viagra", "casino",
    ],
    weight: 1.4,
  },
  Personal: {
    words: [
      "family", "mom", "dad", "dinner", "weekend", "birthday", "trip",
      "vacation", "catching up", "photos", "party", "celebration", "hey buddy",
    ],
    weight: 1.0,
  },
  General: {
    words: ["update", "info", "notice", "hello", "hi", "details"],
    weight: 0.5,
  },
};

/**
 * Classifies an email's text and subject into one of the 10 application categories.
 * Calculates term occurrences, applies category weights, and normalizes into probabilities.
 */
export function classifyEmail(subject: string = "", bodyText: string = ""): ClassificationResult {
  const safeSubject = typeof subject === "string" ? subject : "";
  const safeBody = typeof bodyText === "string" ? bodyText : "";
  const combinedText = `${safeSubject} ${safeSubject} ${safeBody}`.toLowerCase().trim();

  const scores: Record<EmailCategory, number> = {
    Important: 0,
    Deadlines: 0,
    "Jobs & Career": 0,
    Education: 0,
    Meetings: 0,
    Promotions: 0,
    Personal: 0,
    Finance: 0,
    Spam: 0,
    General: 0.5, // Baseline prior for General
  };

  if (combinedText.length === 0) {
    return {
      category: "General",
      confidence: 0.5,
      scores,
    };
  }

  for (const [category, { words, weight }] of Object.entries(CATEGORY_KEYWORDS) as [EmailCategory, { words: string[]; weight: number }][]) {
    let matches = 0;
    for (const word of words) {
      if (word.includes(" ")) {
        if (combinedText.includes(word)) matches += 2.5;
      } else {
        const regex = new RegExp(`\\b${word}\\b`, "g");
        const found = combinedText.match(regex);
        if (found) matches += found.length;
      }
    }
    scores[category] += matches * weight;
  }

  let bestCategory: EmailCategory = "General";
  let maxScore = -1;
  let totalScore = 0;

  for (const [cat, score] of Object.entries(scores) as [EmailCategory, number][]) {
    totalScore += score;
    if (score > maxScore) {
      maxScore = score;
      bestCategory = cat;
    }
  }

  const confidence = totalScore > 0 ? Math.min(Math.round((maxScore / totalScore) * 100) / 100, 0.99) : 0.5;

  return {
    category: bestCategory,
    confidence,
    scores,
  };
}

export async function run(input: { subject: string; bodyText: string }): Promise<ClassificationResult> {
  return classifyEmail(input.subject, input.bodyText);
}
