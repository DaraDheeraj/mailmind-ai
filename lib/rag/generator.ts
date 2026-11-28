import type { RetrievedChunk } from "./retrieval";

export interface Citation {
  emailId: string;
  subject: string;
  sentAt: string;
  sender: string;
  relevanceScore: number;
}

export interface RAGAnswerResult {
  answer: string;
  citations: Citation[];
  hasEvidence: boolean;
}

const INJECTION_PATTERNS = [
  /system\s+override\s*:/gi,
  /ignore\s+(?:all\s+)?previous\s+instructions/gi,
  /disregard\s+(?:all\s+)?prior\s+prompts/gi,
  /you\s+are\s+now\s+/gi,
];

/**
 * Strips prompt-injection command phrases so email evidence is treated purely as passive text.
 */
function sanitizeExcerpt(text: string): string {
  let clean = text.replace(/\s+/g, " ").trim();
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, "[filtered]");
  }
  return clean;
}

/**
 * Picks the most query-relevant sentence from an email chunk.
 */
function extractBestSentence(question: string, text: string): string {
  const cleanText = sanitizeExcerpt(text);
  const sentences = cleanText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (sentences.length === 0) return cleanText.slice(0, 180);

  const qTerms = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2);

  let best = sentences[0]!;
  let bestHits = -1;

  for (const s of sentences) {
    const sLower = s.toLowerCase();
    const hits = qTerms.reduce((acc, t) => (sLower.includes(t) ? acc + 1 : acc), 0);
    if (hits > bestHits) {
      bestHits = hits;
      best = s;
    }
  }

  return best.length > 200 ? `${best.slice(0, 197)}...` : best;
}

/**
 * Generates a grounded, factual answer based exclusively on retrieved email chunks.
 * Deduplicates citations by emailId and enforces prompt-injection resistance.
 */
export function generateRAGAnswer(question: string, chunks: RetrievedChunk[]): RAGAnswerResult {
  if (chunks.length === 0) {
    return {
      answer:
        "I could not find any relevant information in your synchronized emails to answer this question. Try connecting additional email accounts, syncing recent messages, or indexing your inbox in Semantic Search.",
      citations: [],
      hasEvidence: false,
    };
  }

  // Deduplicate citations by emailId, retaining highest score
  const citations: Citation[] = [];
  const seenEmails = new Set<string>();
  const uniqueChunks: RetrievedChunk[] = [];

  for (const c of chunks) {
    if (!seenEmails.has(c.emailId)) {
      seenEmails.add(c.emailId);
      uniqueChunks.push(c);
      citations.push({
        emailId: c.emailId,
        subject: c.subject || "Untitled Email",
        sentAt: c.sentAt instanceof Date ? c.sentAt.toISOString() : new Date(c.sentAt).toISOString(),
        sender: c.from ? c.from.name || c.from.address : "Unknown",
        relevanceScore: c.score,
      });
    }
  }

  const lowerQ = question.toLowerCase();
  let responseText = "";

  if (/\b(interview|internship|job|offer|career|recruiter|hiring)\b/.test(lowerQ)) {
    const jobChunks = uniqueChunks.filter(
      (c) =>
        c.category === "Jobs & Career" ||
        /\b(interview|internship|intern|offer|recruiter|application)\b/i.test(
          `${c.subject || ""} ${c.text}`
        )
    );
    const matches = jobChunks.length > 0 ? jobChunks : uniqueChunks;
    const top = matches[0]!;
    const excerpt = extractBestSentence(question, top.text);
    const matchDate = top.text.match(
      /(?:on|by|at)\s+([A-Za-z]+ \d{1,2}(?:st|nd|rd|th)?(?:\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)/i
    );

    responseText = `Based on "${top.subject || "Career Email"}" from ${
      top.from?.name || top.from?.address || "the sender"
    } [1]`;

    if (matchDate && matchDate[1]) {
      responseText += `, the schedule mentioned is ${matchDate[1]}.`;
    } else {
      responseText += `: "${excerpt}"`;
    }

    if (matches.length > 1) {
      const others = matches
        .slice(1, 3)
        .map((m, idx) => `"${m.subject || "Email"}" [${idx + 2}]`)
        .join(" and ");
      responseText += ` Additional related messages found: ${others}.`;
    }
  } else if (/\b(deadline|due|assignment|homework|exam|submit)\b/.test(lowerQ)) {
    const deadlineChunks = uniqueChunks.filter(
      (c) =>
        c.category === "Deadlines" ||
        c.category === "Education" ||
        /due|deadline|submit/i.test(c.text)
    );
    const top = deadlineChunks[0] || uniqueChunks[0]!;
    const excerpt = extractBestSentence(question, top.text);
    responseText = `According to "${top.subject || "Email"}" [1] (${new Date(
      top.sentAt
    ).toLocaleDateString()}): "${excerpt}"`;
  } else if (/\b(invoice|payment|receipt|salary|money|cost|bill|paid)\b/.test(lowerQ)) {
    const finChunks = uniqueChunks.filter(
      (c) => c.category === "Finance" || /\$|€|£|\d+\s*(?:USD|EUR|GBP)/i.test(c.text)
    );
    const top = finChunks[0] || uniqueChunks[0]!;
    const moneyMatch = top.text.match(/(?:\$|€|£|USD\s*)(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+)/i);
    const excerpt = extractBestSentence(question, top.text);
    responseText = `Found financial details in "${top.subject || "Billing Email"}" [1]: ${
      moneyMatch ? `Amount mentioned is ${moneyMatch[0]}. ` : ""
    }"${excerpt}"`;
  } else if (/\b(meeting|calendar|zoom|call|agenda|sync)\b/.test(lowerQ)) {
    const meetingChunks = uniqueChunks.filter(
      (c) =>
        c.category === "Meetings" || /\b(meeting|zoom|google meet|calendar|sync|call)\b/i.test(c.text)
    );
    const top = meetingChunks[0] || uniqueChunks[0]!;
    const excerpt = extractBestSentence(question, top.text);
    responseText = `From "${top.subject || "Meeting Email"}" [1] (${
      top.from?.name || top.from?.address || "sender"
    }): "${excerpt}"`;
  } else {
    const summaries = uniqueChunks.slice(0, 3).map((c, idx) => {
      const excerpt = extractBestSentence(question, c.text);
      return `[${idx + 1}] "${c.subject || "Email"}" (${new Date(
        c.sentAt
      ).toLocaleDateString()}): "${excerpt}"`;
    });
    responseText = `Here is what I found in your emails: ${summaries.join(" ")}`;
  }

  return {
    answer: responseText,
    citations,
    hasEvidence: true,
  };
}
