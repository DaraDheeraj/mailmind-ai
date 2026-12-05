import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { InboxView, type InboxEmailItem, type AccountOption } from "@/components/email/inbox-view";
import { EmailDetail, type EmailDetailData } from "@/components/email/email-detail";

const sampleAccount: AccountOption = {
  id: "65f000000000000000000001",
  emailAddress: "dheeraj@gmail.com",
  provider: "gmail",
  status: "connected",
  lastSyncAt: "2026-11-26T08:00:00.000Z",
};

const sampleEmailItem: InboxEmailItem = {
  id: "65f000000000000000000011",
  accountId: sampleAccount.id,
  providerMessageId: "msg-1",
  from: { name: "Recruiter", address: "jobs@acme.com" },
  to: ["dheeraj@gmail.com"],
  subject: "Final Interview Schedule Confirmation",
  snippet: "Please confirm your availability for Friday.",
  hasHtml: false,
  hasAttachments: true,
  isRead: false,
  labels: ["INBOX", "UNREAD"],
  sentAt: "2026-11-26T07:30:00.000Z",
  analysis: {
    status: "complete",
    category: "Jobs & Career",
    categoryConfidence: 0.91,
    priority: "High",
    importanceScore: 88,
    summary: "Interview confirmation requested for Friday.",
    sentiment: "positive",
    replyRequired: "yes",
    spamProbability: 0.04,
  },
};

describe("Phase 6 — Smart Unified Inbox UI Components", () => {
  it("renders 'No Email Accounts Connected' state when accounts array is empty", () => {
    const html = renderToStaticMarkup(
      React.createElement(InboxView, {
        initialEmails: [],
        accounts: [],
      })
    );

    expect(html).toContain("No Email Accounts Connected");
    expect(html).toContain("Go to Settings &amp; Connect");
  });

  it("renders empty inbox sync prompt when connected account has zero emails", () => {
    const html = renderToStaticMarkup(
      React.createElement(InboxView, {
        initialEmails: [],
        accounts: [sampleAccount],
      })
    );

    expect(html).toContain("Your inbox is empty");
    expect(html).toContain("Sync Inbox Now");
    expect(html).toContain("dheeraj@gmail.com");
  });

  it("renders email items with AI badges, summary, sorting controls, and pagination button", () => {
    const html = renderToStaticMarkup(
      React.createElement(InboxView, {
        initialEmails: [sampleEmailItem],
        initialPagination: { hasMore: true, nextCursor: "2026-11-25T00:00:00.000Z", count: 1 },
        accounts: [sampleAccount],
        initialCategory: "Jobs & Career",
      })
    );

    expect(html).toContain("Final Interview Schedule Confirmation");
    expect(html).toContain("Interview confirmation requested for Friday.");
    expect(html).toContain("Jobs &amp; Career");
    expect(html).toContain("High priority");
    expect(html).toContain("88 pts");
    expect(html).toContain("Reply");
    expect(html).toContain("Newest First");
    expect(html).toContain("Highest Importance");
    expect(html).toContain("Load more messages");
  });

  it("renders EmailDetail with AI summary, sentiment, tasks, deadlines, entities, and quoted thread toggle", () => {
    const detailData: EmailDetailData = {
      id: sampleEmailItem.id,
      accountId: sampleAccount.id,
      subject: sampleEmailItem.subject,
      from: sampleEmailItem.from,
      to: sampleEmailItem.to,
      cc: ["lead@acme.com"],
      bodyText: "Please submit your portfolio before Friday for $150,000 role.\n\n> On Nov 20 wrote:\n> Previous email text",
      hasHtml: false,
      hasAttachments: true,
      isRead: false,
      labels: ["INBOX"],
      sentAt: sampleEmailItem.sentAt,
      analysis: {
        status: "complete",
        category: "Jobs & Career",
        categoryConfidence: 0.91,
        priority: "High",
        importanceScore: 88,
        summary: "Portfolio submission requested before Friday.",
        sentiment: "positive",
        replyRequired: "yes",
        spamProbability: 0.04,
        entities: [
          { type: "money", text: "$150,000" },
          { type: "organization", text: "Acme Corp" },
        ],
        model: { name: "mailmind-hybrid-nlp", version: "1.0.0" },
        analyzedAt: "2026-11-26T07:31:00.000Z",
      },
      tasks: [
        {
          id: "t1",
          title: "Submit portfolio",
          description: "Please submit your portfolio before Friday",
          dueAt: "2026-11-27T17:00:00.000Z",
          status: "suggested",
        },
      ],
      deadlines: [
        {
          id: "d1",
          title: "Due by Friday",
          dueAt: "2026-11-27T17:00:00.000Z",
          originalPhrase: "before Friday",
          confidence: 0.85,
        },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(EmailDetail, {
        email: detailData,
        onToggleRead: () => {},
      })
    );

    expect(html).toContain("AI Executive Summary");
    expect(html).toContain("Portfolio submission requested before Friday.");
    expect(html).toContain("Importance: 88/100");
    expect(html).toContain("Positive Tone");
    expect(html).toContain("Reply Required");
    expect(html).toContain("Action Items (1)");
    expect(html).toContain("Submit portfolio");
    expect(html).toContain("Detected Deadlines (1)");
    expect(html).toContain("before Friday");
    expect(html).toContain("$150,000");
    expect(html).toContain("Acme Corp");
    expect(html).toContain("Show quoted history");
    expect(html).toContain("Mark read");
    expect(html).toContain("lead@acme.com");
  });

  it("renders high spam risk warning banner and failed analysis retry state", () => {
    const spamDetail: EmailDetailData = {
      id: "65f000000000000000000022",
      accountId: sampleAccount.id,
      subject: "URGENT VERIFY PASSWORD",
      from: { name: "Unknown", address: "phish@example.xyz" },
      to: ["dheeraj@gmail.com"],
      bodyText: "Click here immediately.",
      hasHtml: false,
      hasAttachments: false,
      isRead: true,
      labels: ["INBOX"],
      sentAt: "2026-11-26T07:30:00.000Z",
      analysis: {
        status: "failed",
        category: "Spam",
        categoryConfidence: 0.95,
        priority: "Low",
        importanceScore: 5,
        summary: null,
        sentiment: "negative",
        replyRequired: "no",
        spamProbability: 0.92,
        error: "Timeout during processing",
      },
      tasks: [],
      deadlines: [],
    };

    const html = renderToStaticMarkup(
      React.createElement(EmailDetail, { email: spamDetail })
    );

    expect(html).toContain("Potential Spam or Phishing Detected");
    expect(html).toContain("92% risk probability");
    expect(html).toContain("Analysis failed: Timeout during processing");
    expect(html).toContain("Retry");
  });

  it("applies responsive overflow-wrapping and min-w-0 safeguards for long unbroken content", () => {
    const longUrl =
      "https://accounts.example-enterprise-platform.com/oauth2/v2/auth/callback?code=4/0AeanS0aVeryLongUnbrokenVerificationTokenStringWithoutAnySpaces1234567890";
    const longEmail =
      "extremely.long.automated.notification.sender+bounce.id.123456@subdomain.enterprise-mailer.example.com";

    const inboxHtml = renderToStaticMarkup(
      React.createElement(InboxView, {
        initialEmails: [
          {
            ...sampleEmailItem,
            from: { name: "Enterprise Notification Service", address: longEmail },
            subject: "URGENT_DEPLOYMENT_TICKET_2026_12_05_UNBROKEN_IDENTIFIER_9876543210",
            snippet: `Review ${longUrl}`,
            analysis: {
              ...sampleEmailItem.analysis!,
              summary: `Action required on ${longUrl}`,
            },
          },
        ],
        accounts: [
          sampleAccount,
          {
            id: "65f000000000000000000002",
            emailAddress: longEmail,
            provider: "gmail",
            status: "connected",
            lastSyncAt: "2026-11-26T08:00:00.000Z",
          },
        ],
      })
    );

    expect(inboxHtml).toContain("min-w-0 lg:col-span-5");
    expect(inboxHtml).toContain("min-w-0 lg:col-span-7");
    expect(inboxHtml).toContain("[overflow-wrap:anywhere]");
    expect(inboxHtml).toContain("max-w-full");

    const detailHtml = renderToStaticMarkup(
      React.createElement(EmailDetail, {
        email: {
          id: sampleEmailItem.id,
          accountId: sampleAccount.id,
          subject: "URGENT_DEPLOYMENT_TICKET_2026_12_05_UNBROKEN_IDENTIFIER_9876543210",
          from: { name: "Enterprise Notification Service", address: longEmail },
          to: [longEmail],
          cc: [longEmail],
          bodyText: `Check ${longUrl}`,
          hasHtml: false,
          hasAttachments: false,
          isRead: false,
          labels: ["INBOX"],
          sentAt: sampleEmailItem.sentAt,
          analysis: {
            status: "complete",
            category: "Important",
            categoryConfidence: 0.95,
            priority: "High",
            importanceScore: 95,
            summary: `Summary with ${longUrl}`,
            sentiment: "neutral",
            replyRequired: "yes",
            spamProbability: 0.05,
            entities: [{ type: "url", text: longUrl }],
          },
          tasks: [
            {
              id: "t-long",
              title: `Verify ${longUrl}`,
              description: null,
              dueAt: null,
              status: "pending",
            },
          ],
          deadlines: [
            {
              id: "d-long",
              title: "Deadline_Without_Spaces_1234567890",
              dueAt: "2026-12-06T12:00:00.000Z",
              originalPhrase: "before_2026-12-06_unbroken",
              confidence: 0.9,
            },
          ],
        },
      })
    );

    expect(detailHtml).toContain("[overflow-wrap:anywhere]");
    expect(detailHtml).not.toContain("max-w-[240px]");
    expect(detailHtml).toContain("max-w-full min-w-0 truncate");
  });
});

