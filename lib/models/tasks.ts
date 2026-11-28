import type { ExtractedTask } from "./types";

export type { ExtractedTask };

const TASK_PATTERNS = [
  /(?:please|kindly)\s+(send|submit|review|confirm|sign|complete|fill|check|update|provide|share|follow\s+up|schedule|draft|verify)\s+([^.!?\n]+)/i,
  /(?:action\s+required:?)\s*([^.!?\n]+)/i,
  /(?:can\s+you\s+(?:please\s+)?)(send|submit|review|confirm|check|prepare|provide|verify)\s+([^.!?\n]+)/i,
  /(?:make\s+sure\s+to\s+)([^.!?\n]+)/i,
  /(?:don'?t\s+forget\s+to\s+)([^.!?\n]+)/i,
  /(?:need\s+you\s+to\s+)([^.!?\n]+)/i,
  /(?:could\s+you\s+(?:please\s+)?)(send|submit|review|confirm|check|provide|update)\s+([^.!?\n]+)/i,
  /(?:ensure\s+that\s+)([^.!?\n]+)/i,
  /(?:remember\s+to\s+)([^.!?\n]+)/i,
];

/**
 * Extracts action items and requested tasks from email text.
 */
export function extractTasks(text: string = ""): ExtractedTask[] {
  if (!text || typeof text !== "string" || text.trim().length === 0) {
    return [];
  }

  const tasks: ExtractedTask[] = [];
  const lines = text.split("\n");
  const seenTitles = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(">")) continue; // Skip quotes and blanks

    for (const pattern of TASK_PATTERNS) {
      const match = trimmed.match(pattern);
      if (match) {
        const fullSpan = match[0].trim();
        const start = text.indexOf(fullSpan);
        const end = start !== -1 ? start + fullSpan.length : 0;

        let title = fullSpan.charAt(0).toUpperCase() + fullSpan.slice(1);
        if (title.length > 100) title = title.slice(0, 97) + "...";

        const normKey = title.toLowerCase();
        if (!seenTitles.has(normKey)) {
          seenTitles.add(normKey);
          tasks.push({
            title,
            description: trimmed,
            dueAt: null,
            confidence: 0.85,
            evidence: start !== -1 ? { text: fullSpan, start, end } : null,
          });
        }
        break; // One task per line
      }
    }
  }

  return tasks;
}

export async function run(input: { text: string }): Promise<ExtractedTask[]> {
  return extractTasks(input.text);
}
