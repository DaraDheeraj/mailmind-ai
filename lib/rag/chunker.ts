import type { EmailDoc, EmailChunkDoc } from "@/types/models";
import type { EmailCategory } from "@/constants";

export interface TextChunk {
  chunkIndex: number;
  text: string;
}

const MAX_CHUNK_CHARS = 1000;

/**
 * Splits an oversized paragraph into sentence-aligned chunks <= MAX_CHUNK_CHARS.
 */
function splitLongParagraph(para: string): string[] {
  if (para.length <= MAX_CHUNK_CHARS) return [para];

  const sentences = para.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);
  const parts: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (sentence.length > MAX_CHUNK_CHARS) {
      if (current) {
        parts.push(current.trim());
        current = "";
      }
      for (let i = 0; i < sentence.length; i += MAX_CHUNK_CHARS) {
        parts.push(sentence.slice(i, i + MAX_CHUNK_CHARS).trim());
      }
      continue;
    }

    if ((current ? `${current} ${sentence}` : sentence).length > MAX_CHUNK_CHARS) {
      if (current) parts.push(current.trim());
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current.trim().length > 0) {
    parts.push(current.trim());
  }

  return parts;
}

/**
 * Splits text into coherent paragraphs/chunks of roughly 250 words (~1000 chars),
 * preserving paragraph and sentence boundaries.
 */
export function chunkEmailText(subject: string = "", bodyText: string = ""): TextChunk[] {
  const safeSubject = typeof subject === "string" ? subject.trim() : "";
  const safeBody = typeof bodyText === "string" ? bodyText.trim() : "";

  const fullText = safeSubject
    ? safeBody
      ? `Subject: ${safeSubject}\n\n${safeBody}`
      : `Subject: ${safeSubject}`
    : safeBody;

  if (!fullText) return [];

  const rawParagraphs = fullText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const paragraphs = rawParagraphs.flatMap(splitLongParagraph);

  const chunks: TextChunk[] = [];
  let currentText = "";
  let chunkIndex = 0;

  for (const para of paragraphs) {
    if (currentText && `${currentText}\n\n${para}`.length > MAX_CHUNK_CHARS) {
      chunks.push({ chunkIndex: chunkIndex++, text: currentText.trim() });
      currentText = para;
    } else {
      currentText = currentText ? `${currentText}\n\n${para}` : para;
    }
  }

  if (currentText.trim().length > 0) {
    chunks.push({ chunkIndex: chunkIndex++, text: currentText.trim() });
  }

  return chunks;
}

/**
 * Transforms an EmailDoc into a set of EmailChunkDocs (without embedding yet).
 */
export function prepareEmailChunks(
  email: EmailDoc,
  category: EmailCategory | null = null
): Omit<EmailChunkDoc, "_id" | "embedding" | "embeddingModel">[] {
  const textChunks = chunkEmailText(email.subject, email.bodyText);

  return textChunks.map((tc) => ({
    userId: email.userId,
    accountId: email.accountId,
    emailId: email._id,
    threadId: email.threadId,
    chunkIndex: tc.chunkIndex,
    text: tc.text,
    category,
    sentAt: email.sentAt,
  }));
}
