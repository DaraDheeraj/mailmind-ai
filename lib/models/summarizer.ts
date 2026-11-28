import type { ExtractedDeadline, ExtractedEntity, ExtractedTask, SummaryResult } from "./types";

export type { SummaryResult };

interface SummarizeInput {
  subject: string;
  newContent: string;
  category: string;
  deadlines: ExtractedDeadline[];
  tasks: ExtractedTask[];
  entities: ExtractedEntity[];
  replyRequired: boolean;
}

/**
 * Generates a concise, factually grounded summary of an email message.
 * Adheres to the recommended structure: Overview + Key Facts + Action Required.
 */
export function generateSummary(input: SummarizeInput): string {
  const { subject, newContent, deadlines, tasks, entities, replyRequired } = input;
  const safeSubject = typeof subject === "string" ? subject.trim() : "";
  const safeContent = typeof newContent === "string" ? newContent.trim() : "";

  if (!safeContent && !safeSubject) {
    return "Empty email message.";
  }

  const sentences = safeContent
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 5 && !s.startsWith(">"));

  // 1. Overview sentence
  let overview = sentences[0] || safeSubject || "Incoming email message.";
  if (safeSubject && safeSubject !== "(No Subject)" && !overview.toLowerCase().includes(safeSubject.toLowerCase())) {
    overview = `Regarding "${safeSubject}": ${overview}`;
  }

  // 2. Key extracted facts (dates, amounts, entities)
  const facts: string[] = [];
  const firstMoney = entities.find((e) => e.type === "money");
  if (firstMoney) {
    facts.push(`Amount mentioned: ${firstMoney.text}`);
  }

  const firstDeadline = deadlines[0];
  if (firstDeadline) {
    facts.push(`Due: ${firstDeadline.originalPhrase}`);
  }

  // 3. Action / next steps
  let actionNote = "";
  const firstTask = tasks[0];
  if (firstTask) {
    actionNote = `Action requested: ${firstTask.title}.`;
  } else if (replyRequired) {
    actionNote = "A reply or confirmation is requested.";
  } else {
    actionNote = "Informational notice; no immediate action required.";
  }

  const parts = [overview];
  if (facts.length > 0) parts.push(facts.join(", ") + ".");
  parts.push(actionNote);

  return parts.join(" ");
}

export async function run(input: SummarizeInput): Promise<SummaryResult> {
  const summary = generateSummary(input);
  const bulletPoints: string[] = [];

  if (input.tasks.length > 0) {
    for (const t of input.tasks.slice(0, 3)) {
      bulletPoints.push(`Task: ${t.title}`);
    }
  }
  if (input.deadlines.length > 0) {
    bulletPoints.push(`Deadline: ${input.deadlines[0]?.originalPhrase}`);
  }
  const money = input.entities.find((e) => e.type === "money");
  if (money) {
    bulletPoints.push(`Payment / Amount: ${money.text}`);
  }

  return { summary, bulletPoints };
}
