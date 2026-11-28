import { separateQuotedHistory } from "@/lib/sync/normalizer";
import { classifyEmail, run as runClassifier } from "./classifier";
import { extractDeadlines, run as runDeadlines } from "./deadlines";
import { extractTasks, run as runTasks } from "./tasks";
import { extractEntities, run as runEntities } from "./entities";
import { analyzeSentimentAndReply, run as runSentiment } from "./sentiment";
import { calculatePriority, run as runPriority } from "./priority";
import { detectSpam, run as runSpam } from "./spam";
import { generateSummary, run as runSummarizer } from "./summarizer";
import type { AnalysisOutput, EmailAnalysisInput } from "./types";

export type { AnalysisOutput, EmailAnalysisInput };

/**
 * Orchestrates the full AI/ML processing pipeline for an email message.
 * Executes classification, deadline extraction, task identification, entity recognition,
 * sentiment analysis, and spam detection concurrently via Promise.all.
 */
export async function analyzeEmailContent(input: EmailAnalysisInput): Promise<AnalysisOutput> {
  const { subject = "", bodyText = "", sentAt = new Date(), senderAddress } = input;

  // 1. Preprocess: isolate new content from previous quoted replies
  const { newContent } = separateQuotedHistory(bodyText);
  const activeContent = newContent && newContent.length > 0 ? newContent : bodyText;

  // 2. Concurrently execute independent NLP analysis models via Promise.all
  const [
    classResult,
    deadlines,
    tasks,
    entities,
    sentimentResult,
    spamResult,
  ] = await Promise.all([
    runClassifier({ subject, bodyText: activeContent }),
    runDeadlines({ text: activeContent, referenceDate: sentAt }),
    runTasks({ text: activeContent }),
    runEntities({ text: activeContent }),
    runSentiment({ text: activeContent }),
    runSpam({ subject, bodyText: activeContent, senderAddress }),
  ]);

  // 3. Calculate 0-100 importance score and priority level
  const priorityResult = await runPriority({
    subject,
    bodyText: activeContent,
    category: classResult.category,
    hasDeadlines: deadlines.length > 0,
    hasTasks: tasks.length > 0,
    replyRequired: sentimentResult.replyRequired === "yes",
    spamProbability: spamResult.spamProbability,
  });

  // 4. Generate structured grounded summary
  const summaryResult = await runSummarizer({
    subject,
    newContent: activeContent,
    category: classResult.category,
    deadlines,
    tasks,
    entities,
    replyRequired: sentimentResult.replyRequired === "yes",
  });

  return {
    category: classResult.category,
    categoryConfidence: classResult.confidence,
    importanceScore: priorityResult.score,
    priority: priorityResult.priority,
    summary: summaryResult.summary,
    sentiment: sentimentResult.sentiment,
    replyRequired: sentimentResult.replyRequired,
    spamProbability: spamResult.spamProbability,
    isSpam: spamResult.isSpam,
    spamReasons: spamResult.reasons,
    entities,
    deadlines,
    tasks,
    modelMetadata: {
      name: "mailmind-hybrid-nlp",
      version: "1.0.0",
      rulesVersion: "2026.11",
    },
  };
}

/**
 * Synchronous variant of orchestrator for callers that require immediate synchronous evaluation.
 */
export function analyzeEmailContentSync(input: EmailAnalysisInput): AnalysisOutput {
  const { subject = "", bodyText = "", sentAt = new Date(), senderAddress } = input;

  const { newContent } = separateQuotedHistory(bodyText);
  const activeContent = newContent && newContent.length > 0 ? newContent : bodyText;

  const classResult = classifyEmail(subject, activeContent);
  const deadlines = extractDeadlines(activeContent, sentAt);
  const tasks = extractTasks(activeContent);
  const entities = extractEntities(activeContent);
  const sentimentResult = analyzeSentimentAndReply(activeContent);
  const spamResult = detectSpam(subject, activeContent, senderAddress);

  const priorityResult = calculatePriority(
    subject,
    activeContent,
    classResult.category,
    deadlines.length > 0,
    tasks.length > 0,
    sentimentResult.replyRequired === "yes",
    spamResult.spamProbability
  );

  const summary = generateSummary({
    subject,
    newContent: activeContent,
    category: classResult.category,
    deadlines,
    tasks,
    entities,
    replyRequired: sentimentResult.replyRequired === "yes",
  });

  return {
    category: classResult.category,
    categoryConfidence: classResult.confidence,
    importanceScore: priorityResult.score,
    priority: priorityResult.priority,
    summary,
    sentiment: sentimentResult.sentiment,
    replyRequired: sentimentResult.replyRequired,
    spamProbability: spamResult.spamProbability,
    isSpam: spamResult.isSpam,
    spamReasons: spamResult.reasons,
    entities,
    deadlines,
    tasks,
    modelMetadata: {
      name: "mailmind-hybrid-nlp",
      version: "1.0.0",
      rulesVersion: "2026.11",
    },
  };
}
