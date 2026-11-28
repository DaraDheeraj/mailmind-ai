import type { SpamDetectionResult } from "./types";

export type { SpamDetectionResult };

const PHISHING_PHRASES = [
  "verify your account", "account suspended", "urgent wire transfer", "claim your prize",
  "lottery winner", "inherited funds", "cryptocurrency investment", "guaranteed profit",
  "click here to unlock", "wire money", "send bitcoin", "confidential proposal",
  "dear beneficiary", "act immediately to prevent closure", "nigerian prince",
  "double your money", "bank account locked", "confirm your identity immediately",
  "you have won", "risk-free investment", "viagra", "casino bonus",
];

const SUSPICIOUS_TLDS = [".xyz", ".top", ".click", ".work", ".loan", ".buzz", ".gq"];

/**
 * Deterministic, rule-based spam and phishing detection model.
 * Evaluates phishing phrases, link structures, uppercase ratios, and spoofing indicators.
 */
export function detectSpam(
  subject: string = "",
  bodyText: string = "",
  senderAddress?: string
): SpamDetectionResult {
  const safeSubject = typeof subject === "string" ? subject : "";
  const safeBody = typeof bodyText === "string" ? bodyText : "";
  const combined = `${safeSubject} ${safeBody}`.toLowerCase().trim();

  if (combined.length === 0) {
    return {
      isSpam: false,
      spamProbability: 0.05,
      reasons: [],
    };
  }

  const reasons: string[] = [];
  let score = 0.05; // Base normal probability

  // 1. Phishing & scam keyword detection
  let phraseMatches = 0;
  for (const phrase of PHISHING_PHRASES) {
    if (combined.includes(phrase)) {
      phraseMatches++;
      reasons.push(`Suspicious terminology matched: "${phrase}"`);
    }
  }
  if (phraseMatches > 0) {
    score += Math.min(phraseMatches * 0.35, 0.7);
  }

  // 2. Excessive ALL CAPS in subject line
  const lettersOnly = safeSubject.replace(/[^A-Za-z]/g, "");
  if (lettersOnly.length >= 8) {
    const uppercaseCount = safeSubject.replace(/[^A-Z]/g, "").length;
    const uppercaseRatio = uppercaseCount / lettersOnly.length;
    if (uppercaseRatio > 0.75) {
      score += 0.25;
      reasons.push("Excessive uppercase lettering in subject line");
    }
  }

  // 3. Excessive exclamation marks or currency symbols
  if (/!{3,}/.test(safeSubject) || /\${3,}/.test(safeSubject)) {
    score += 0.2;
    reasons.push("Multiple consecutive exclamation or dollar signs");
  }

  // 4. IP-based URL links (e.g. http://192.168.1.1/login)
  if (/https?:\/\/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/i.test(safeBody)) {
    score += 0.4;
    reasons.push("Direct IP address embedded in hyperlinked URL");
  }

  // 5. Suspicious uncommon TLDs in links
  for (const tld of SUSPICIOUS_TLDS) {
    if (safeBody.toLowerCase().includes(tld)) {
      score += 0.15;
      reasons.push(`Suspicious top-level domain observed: ${tld}`);
      break;
    }
  }

  // 6. Sender domain spoofing checks (e.g. claims to be Security from a generic free email provider)
  if (senderAddress) {
    const sLower = senderAddress.toLowerCase();
    const isFreeMail = /@(gmail\.com|yahoo\.com|hotmail\.com|outlook\.com)$/i.test(sLower);
    const mentionsSecurity = /security|paypal|google|apple|bank|alert/i.test(safeSubject);
    if (isFreeMail && mentionsSecurity) {
      score += 0.3;
      reasons.push("Official security alert sent from public free webmail address");
    }
  }

  const spamProbability = Math.max(0.01, Math.min(0.99, Math.round(score * 100) / 100));
  const isSpam = spamProbability >= 0.7;

  return {
    isSpam,
    spamProbability,
    reasons,
  };
}

export async function run(input: {
  subject: string;
  bodyText: string;
  senderAddress?: string;
}): Promise<SpamDetectionResult> {
  return detectSpam(input.subject, input.bodyText, input.senderAddress);
}

