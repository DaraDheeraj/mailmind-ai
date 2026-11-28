import { describe, expect, it } from "vitest";
import { classifyEmail, run as runClassifier } from "@/lib/models/classifier";
import { extractDeadlines, run as runDeadlines } from "@/lib/models/deadlines";
import { extractTasks, run as runTasks } from "@/lib/models/tasks";
import { extractEntities, run as runEntities } from "@/lib/models/entities";
import { analyzeSentimentAndReply, run as runSentiment } from "@/lib/models/sentiment";
import { calculatePriority, run as runPriority } from "@/lib/models/priority";
import { detectSpam, run as runSpam } from "@/lib/models/spam";
import { generateSummary, run as runSummarizer } from "@/lib/models/summarizer";
import { analyzeEmailContent, analyzeEmailContentSync } from "@/lib/models/orchestrator";

describe("Phase 4 — AI/ML Models: Classifier", () => {
  it("classifies emails into all distinct categories based on weighted keywords", async () => {
    const jobEmail = classifyEmail(
      "Interview Invitation: Senior Software Engineer at Google",
      "We would like to invite you to a technical interview for the Senior Software Engineer position. Please review your resume."
    );
    expect(jobEmail.category).toBe("Jobs & Career");
    expect(jobEmail.confidence).toBeGreaterThanOrEqual(0.6);

    const financeEmail = classifyEmail(
      "Invoice #1042 for Software Services",
      "Your monthly billing invoice of $450.00 is attached. Please submit payment via wire transfer or credit card."
    );
    expect(financeEmail.category).toBe("Finance");

    const eduEmail = classifyEmail(
      "CS50 Homework 3 Submission and Syllabus Update",
      "Dear students, please submit assignment 3 on Canvas before Friday. Professor Smith will review quiz grades."
    );
    expect(eduEmail.category).toBe("Education");

    const promoEmail = classifyEmail(
      "Black Friday Flash Sale: 50% Off Everything!",
      "Limited time offer! Use coupon code SAVE50 to get a 50% discount. Free shipping on all orders. Unsubscribe here."
    );
    expect(promoEmail.category).toBe("Promotions");

    const importantEmail = classifyEmail(
      "Urgent: Security Alert - Password Reset Verification Code",
      "Action required: We detected unusual sign-in activity. Use confirmation code 849201 to reset your password immediately."
    );
    expect(importantEmail.category).toBe("Important");

    const meetingEmail = classifyEmail(
      "Project Sync & Architecture Review",
      "Let's sync tomorrow via Google Meet. Here is the calendar invite and dial-in details."
    );
    expect(meetingEmail.category).toBe("Meetings");

    const deadlineEmail = classifyEmail(
      "Final Notice: Grant Proposal Cutoff",
      "This is the final notice. The deadline is tomorrow; submit before the cut-off date."
    );
    expect(deadlineEmail.category).toBe("Deadlines");

    const personalEmail = classifyEmail(
      "Weekend family dinner",
      "Hey buddy, mom and dad are planning a trip this weekend. Let's have dinner together!"
    );
    expect(personalEmail.category).toBe("Personal");

    const spamEmail = classifyEmail(
      "You have won the international lottery!",
      "Claim your prize immediately. Wire money to our crypto investment beneficiary to release funds."
    );
    expect(spamEmail.category).toBe("Spam");
  });

  it("handles empty, whitespace, and null inputs gracefully in classifier", async () => {
    const emptyResult = classifyEmail("", "");
    expect(emptyResult.category).toBe("General");
    expect(emptyResult.confidence).toBe(0.5);

    const whitespaceResult = await runClassifier({ subject: "   ", bodyText: "   " });
    expect(whitespaceResult.category).toBe("General");

    const partialEmpty = classifyEmail("Hello", "");
    expect(partialEmpty.category).toBe("General");
  });
});

describe("Phase 4 — AI/ML Models: Deadlines Extractor", () => {
  it("extracts explicit and relative deadlines anchored to message date", () => {
    const sentAt = new Date("2026-11-04T12:00:00Z"); // A Wednesday
    const body = "Please submit the final report by November 15, 2026. Also send the initial draft tomorrow.";

    const deadlines = extractDeadlines(body, sentAt);
    expect(deadlines.length).toBeGreaterThanOrEqual(2);

    const nov15 = deadlines.find((d) => d.originalPhrase.includes("November 15"));
    expect(nov15).toBeDefined();
    expect(nov15?.dueAt.getUTCMonth()).toBe(10); // November is 10 (0-indexed)
    expect(nov15?.dueAt.getUTCDate()).toBe(15);
    expect(nov15?.confidence).toBeGreaterThanOrEqual(0.7);

    const tomorrow = deadlines.find((d) => d.originalPhrase === "tomorrow");
    expect(tomorrow).toBeDefined();
    expect(tomorrow?.dueAt.getDate()).toBe(sentAt.getDate() + 1);
  });

  it("extracts ISO dates and weekday mentions", async () => {
    const sentAt = new Date("2026-11-04T12:00:00Z"); // Wednesday
    const body = "Release milestone set for 2026-12-01. Please finish review by Friday.";

    const deadlines = await runDeadlines({ text: body, referenceDate: sentAt });
    expect(deadlines.length).toBeGreaterThanOrEqual(2);

    const iso = deadlines.find((d) => d.originalPhrase === "2026-12-01");
    expect(iso).toBeDefined();
    expect(iso?.dueAt.getUTCFullYear()).toBe(2026);
    expect(iso?.dueAt.getUTCMonth()).toBe(11); // December
    expect(iso?.dueAt.getUTCDate()).toBe(1);

    const friday = deadlines.find((d) => d.originalPhrase.toLowerCase().includes("friday"));
    expect(friday).toBeDefined();
  });

  it("handles empty or invalid inputs for deadlines without crashing", () => {
    expect(extractDeadlines("")).toEqual([]);
    expect(extractDeadlines("   ")).toEqual([]);
    expect(extractDeadlines("No dates here at all, just casual banter.")).toEqual([]);
  });
});

describe("Phase 4 — AI/ML Models: Tasks Extractor", () => {
  it("extracts imperative action items and task requests with evidence spans", () => {
    const body = `
Hi Dheeraj,
Thanks for the update on the migration.
Please review the system architecture diagram and confirm the API changes.
Action required: submit your travel expenses by 5 PM.
Can you please check the database indexes?
    `.trim();

    const tasks = extractTasks(body);
    expect(tasks.length).toBeGreaterThanOrEqual(3);
    expect(tasks.some((t) => t.title.toLowerCase().includes("review"))).toBe(true);
    expect(tasks.some((t) => t.title.toLowerCase().includes("submit"))).toBe(true);
    expect(tasks.some((t) => t.title.toLowerCase().includes("check"))).toBe(true);

    const firstTask = tasks[0];
    expect(firstTask?.evidence).toBeDefined();
    expect(firstTask?.confidence).toBeGreaterThan(0.7);
  });

  it("filters out quoted lines and deduplicates identical tasks", async () => {
    const body = `
Please submit the monthly report.
> Please submit the monthly report from last week.
> On Nov 1 wrote: please send the logs.
Please submit the monthly report.
    `.trim();

    const tasks = await runTasks({ text: body });
    expect(tasks.length).toBe(1);
    expect(tasks[0]?.title.toLowerCase()).toContain("submit the monthly report");
  });

  it("handles empty and non-task inputs safely", () => {
    expect(extractTasks("")).toEqual([]);
    expect(extractTasks("   ")).toEqual([]);
    expect(extractTasks("Just a friendly hello with no tasks.")).toEqual([]);
  });
});

describe("Phase 4 — AI/ML Models: Entities Extractor", () => {
  it("extracts named entities including money, URLs, email, phone numbers and organizations", async () => {
    const body = "Google and Stripe approved our budget of $12,500. Check the portal at https://corp.google.com or email lead@google.com or call +1-800-555-0199.";
    const entities = await runEntities({ text: body });

    const money = entities.find((e) => e.type === "money");
    expect(money?.text).toBe("$12,500");

    const url = entities.find((e) => e.type === "url");
    expect(url?.text).toBe("https://corp.google.com");

    const person = entities.find((e) => e.type === "person");
    expect(person?.text).toBe("lead@google.com");

    const phone = entities.find((e) => e.type === "phone");
    expect(phone?.text).toBe("+1-800-555-0199");

    const orgs = entities.filter((e) => e.type === "organization");
    expect(orgs.length).toBeGreaterThanOrEqual(2);
    expect(orgs.some((o) => o.text === "Google")).toBe(true);
    expect(orgs.some((o) => o.text === "Stripe")).toBe(true);
  });

  it("handles empty entity extraction gracefully", () => {
    expect(extractEntities("")).toEqual([]);
    expect(extractEntities("   ")).toEqual([]);
  });
});

describe("Phase 4 — AI/ML Models: Sentiment & Reply Detector", () => {
  it("scores sentiment and accurately identifies when a reply is required", async () => {
    const questionEmail = "Thank you so much for the update! Could you please let me know your thoughts?";
    const res = await runSentiment({ text: questionEmail });
    expect(res.sentiment).toBe("positive");
    expect(res.replyRequired).toBe("yes");

    const noticeEmail = "This is an automated notification. Do not reply to this email.";
    const noticeRes = analyzeSentimentAndReply(noticeEmail);
    expect(noticeRes.replyRequired).toBe("no");

    const negativeEmail = "This delay is completely unacceptable and causes a huge problem for our team.";
    const negRes = analyzeSentimentAndReply(negativeEmail);
    expect(negRes.sentiment).toBe("negative");
    expect(negRes.score).toBeLessThan(0);
  });

  it("handles empty sentiment input safely", () => {
    const res = analyzeSentimentAndReply("");
    expect(res.sentiment).toBe("neutral");
    expect(res.score).toBe(0);
    expect(res.replyRequired).toBe("no");
  });
});

describe("Phase 4 — AI/ML Models: Spam & Phishing Detector", () => {
  it("flags phishing phrases, suspicious links, and deceptive senders", async () => {
    const phishingEmail = await runSpam({
      subject: "URGENT: ACCOUNT SUSPENDED - VERIFY YOUR IDENTITY IMMEDIATELY!!!",
      bodyText: "Dear customer, your bank account is locked. Wire money or verify your account at http://192.168.1.100/login to prevent closure.",
      senderAddress: "security-support@gmail.com",
    });

    expect(phishingEmail.isSpam).toBe(true);
    expect(phishingEmail.spamProbability).toBeGreaterThanOrEqual(0.7);
    expect(phishingEmail.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it("recognizes legitimate messages with very low spam probability", () => {
    const cleanEmail = detectSpam(
      "Team Weekly Sync Meeting Agenda",
      "Hi everyone, attached is the agenda for our sprint review tomorrow at 2 PM.",
      "manager@company.com"
    );

    expect(cleanEmail.isSpam).toBe(false);
    expect(cleanEmail.spamProbability).toBeLessThan(0.3);
  });

  it("handles empty spam input safely", () => {
    const empty = detectSpam("", "");
    expect(empty.isSpam).toBe(false);
    expect(empty.spamProbability).toBe(0.05);
    expect(empty.reasons).toEqual([]);
  });
});

describe("Phase 4 — AI/ML Models: Priority & Importance Scorer", () => {
  it("computes 0-100 importance score and priority levels", async () => {
    const urgentJob = await runPriority({
      subject: "Urgent: Final Interview Schedule Confirmation",
      bodyText: "We need your immediate response to confirm the final round tomorrow. Urgent!",
      category: "Jobs & Career",
      hasDeadlines: true,
      hasTasks: true,
      replyRequired: true,
    });
    expect(urgentJob.score).toBeGreaterThanOrEqual(70);
    expect(urgentJob.priority).toBe("High");
    expect(urgentJob.reasons.length).toBeGreaterThan(0);

    const newsletter = calculatePriority(
      "Weekly Deals & Discounts",
      "Check out this week's coupons and promotions. To stop receiving emails, click unsubscribe.",
      "Promotions",
      false,
      false,
      false
    );
    expect(newsletter.score).toBeLessThan(35);
    expect(newsletter.priority).toBe("Low");
  });

  it("demotes spam messages to lowest priority score", () => {
    const spamPriority = calculatePriority(
      "You have won $5,000,000",
      "Claim your prize now!",
      "Spam",
      true,
      true,
      true,
      0.95
    );
    expect(spamPriority.priority).toBe("Low");
    expect(spamPriority.score).toBeLessThanOrEqual(10);
  });
});

describe("Phase 4 — AI/ML Models: Summarizer", () => {
  it("generates grounded summary and bullet points", async () => {
    const res = await runSummarizer({
      subject: "Q4 Marketing Budget",
      newContent: "Please review the proposed marketing spend for Q4. We need your approval before Friday.",
      category: "Finance",
      deadlines: [{ title: "Friday", dueAt: new Date(), timezone: "UTC", originalPhrase: "before Friday", confidence: 0.9 }],
      tasks: [{ title: "Review proposed marketing spend", description: "Please review", dueAt: null, confidence: 0.85, evidence: null }],
      entities: [{ type: "money", text: "$50,000", start: 0, end: 7 }],
      replyRequired: true,
    });

    expect(res.summary).toContain("Marketing Budget");
    expect(res.bulletPoints.length).toBeGreaterThanOrEqual(2);
  });

  it("handles empty summarizer input gracefully", () => {
    const summary = generateSummary({
      subject: "",
      newContent: "",
      category: "General",
      deadlines: [],
      tasks: [],
      entities: [],
      replyRequired: false,
    });
    expect(summary).toBe("Empty email message.");
  });
});

describe("Phase 4 — AI/ML Models: Orchestrator Pipeline", () => {
  it("end-to-end async analyzer runs all models concurrently with Promise.all", async () => {
    const output = await analyzeEmailContent({
      subject: "Action Required: Review Q4 Budget by Friday",
      bodyText: "Please review the Q4 financial budget of $50,000 before Friday. Are you available for a brief sync?",
      sentAt: new Date("2026-11-04T10:00:00Z"),
      senderAddress: "finance@company.com",
    });

    expect(output.category).toBeDefined();
    expect(output.importanceScore).toBeGreaterThanOrEqual(60);
    expect(output.priority).toMatch(/^(High|Medium)$/);
    expect(output.summary).toContain("budget");
    expect(output.deadlines.length).toBeGreaterThan(0);
    expect(output.tasks.length).toBeGreaterThan(0);
    expect(output.entities.some((e) => e.type === "money")).toBe(true);
    expect(output.replyRequired).toBe("yes");
    expect(output.spamProbability).toBeDefined();
    expect(output.modelMetadata.name).toBe("mailmind-hybrid-nlp");
  });

  it("sync variant works identically for synchronous callers", () => {
    const output = analyzeEmailContentSync({
      subject: "Meeting Tomorrow",
      bodyText: "Let's meet tomorrow to discuss the release.",
      sentAt: new Date("2026-11-04T10:00:00Z"),
    });

    expect(output.category).toBe("Meetings");
    expect(output.deadlines.length).toBeGreaterThan(0);
    expect(output.priority).toBeDefined();
  });

  it("handles completely blank/empty email input in orchestrator", async () => {
    const output = await analyzeEmailContent({
      subject: "",
      bodyText: "",
    });

    expect(output.category).toBe("General");
    expect(output.deadlines).toEqual([]);
    expect(output.tasks).toEqual([]);
    expect(output.entities).toEqual([]);
    expect(output.priority).toBe("Medium"); // 50 baseline
  });
});
