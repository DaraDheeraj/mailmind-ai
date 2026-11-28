import type { EmailCategory, PriorityLevel } from "@/constants";

export interface ExtractedEntity {
  type: "organization" | "person" | "money" | "date" | "url" | "phone";
  text: string;
  start: number;
  end: number;
}

export interface ExtractedDeadline {
  title: string;
  dueAt: Date;
  timezone: string;
  originalPhrase: string;
  confidence: number;
}

export interface ExtractedTask {
  title: string;
  description: string | null;
  dueAt: Date | null;
  confidence: number;
  evidence: {
    text: string;
    start: number;
    end: number;
  } | null;
}

export interface ClassificationResult {
  category: EmailCategory;
  confidence: number;
  scores: Record<EmailCategory, number>;
}

export interface PriorityScoreResult {
  score: number; // 0 - 100
  priority: PriorityLevel;
  reasons: string[];
}

export interface SentimentAnalysisResult {
  sentiment: "positive" | "neutral" | "negative";
  score: number;
  replyRequired: "yes" | "no" | "uncertain";
}

export interface SpamDetectionResult {
  isSpam: boolean;
  spamProbability: number;
  reasons: string[];
}

export interface SummaryResult {
  summary: string;
  bulletPoints: string[];
}

export interface AnalysisOutput {
  category: EmailCategory;
  categoryConfidence: number;
  importanceScore: number;
  priority: PriorityLevel;
  summary: string;
  sentiment: "positive" | "neutral" | "negative";
  replyRequired: "yes" | "no" | "uncertain";
  spamProbability: number;
  isSpam?: boolean;
  spamReasons?: string[];
  entities: ExtractedEntity[];
  deadlines: ExtractedDeadline[];
  tasks: ExtractedTask[];
  modelMetadata: {
    name: string;
    version: string;
    rulesVersion: string;
  };
}

export interface EmailAnalysisInput {
  subject: string;
  bodyText: string;
  sentAt?: Date;
  senderAddress?: string;
}
