import { describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";
import { cleanHtml, normalizeEmail, parseAddressHeader, parseAddressList, separateQuotedHistory } from "@/lib/sync/normalizer";
import type { ProviderRawMessage } from "@/lib/providers/types";

describe("Phase 3 — Email Normalizer & Parser", () => {
  it("cleans HTML, strips scripts and styles, and converts linebreaks", () => {
    const dirtyHtml = `
      <html>
        <head><style>.ad { display:none; }</style></head>
        <body>
          <script>console.log("malicious");</script>
          <p>Hello <b>World</b>!</p>
          <img src="tracker.gif" width="1" height="1" />
          <div>Please review the attached invoice for &dollar;500 &amp; confirm.</div>
          <br/>
          <p>Thanks,<br>Finance Team</p>
        </body>
      </html>
    `;

    const cleaned = cleanHtml(dirtyHtml);
    expect(cleaned).not.toContain("<script>");
    expect(cleaned).not.toContain("console.log");
    expect(cleaned).not.toContain("<style>");
    expect(cleaned).not.toContain("tracker.gif");
    expect(cleaned).toContain("Hello World!");
    expect(cleaned).toContain("Please review the attached invoice for $500 & confirm.");
    expect(cleaned).toContain("Finance Team");
  });

  it("separates quoted email reply history from new content", () => {
    const message = `
Hi Dheeraj,

Yes, tomorrow at 3 PM works perfectly for the interview.

On Thu, Nov 6, 2026 at 2:15 PM Recruiter <recruiter@tech.com> wrote:
> Hi candidate,
> Are you available tomorrow for a technical interview?
> Best,
> Tech Recruiter
    `.trim();

    const { newContent, quotedContent } = separateQuotedHistory(message);
    expect(newContent).toContain("Hi Dheeraj,");
    expect(newContent).toContain("Yes, tomorrow at 3 PM works perfectly for the interview.");
    expect(newContent).not.toContain("On Thu, Nov 6, 2026");

    expect(quotedContent).toContain("On Thu, Nov 6, 2026 at 2:15 PM Recruiter");
    expect(quotedContent).toContain("> Are you available tomorrow");
  });

  it("parses single and multiple RFC 2822 email address headers", () => {
    const single = parseAddressHeader('"Sarah Connor" <sarah@cyberdyne.com>');
    expect(single).toEqual({
      name: "Sarah Connor",
      address: "sarah@cyberdyne.com",
    });

    const bare = parseAddressHeader("admin@domain.org");
    expect(bare).toEqual({
      name: null,
      address: "admin@domain.org",
    });

    const list = parseAddressList("alice@work.com, \"Bob Vance\" <bob@vance.com>, charlie@work.com");
    expect(list).toEqual(["alice@work.com", "bob@vance.com", "charlie@work.com"]);
  });

  it("normalizes provider raw message into EmailDoc schema", () => {
    const userId = new ObjectId();
    const accountId = new ObjectId();

    const raw: ProviderRawMessage = {
      id: "gmail_msg_1001",
      threadId: "gmail_thread_500",
      internalDate: "1762512000000",
      labelIds: ["INBOX", "UNREAD", "CATEGORY_PERSONAL"],
      snippet: "Meeting tomorrow at 10 AM",
      headers: [
        { name: "From", value: "Team Lead <lead@company.com>" },
        { name: "To", value: "me@company.com" },
        { name: "Subject", value: "Project Sync" },
        { name: "Date", value: "Fri, 07 Nov 2026 10:00:00 +0000" },
      ],
      bodyText: "Let's sync up tomorrow morning at 10 AM.",
      hasAttachments: true,
    };

    const normalized = normalizeEmail({ raw, userId, accountId });

    expect(normalized.userId).toEqual(userId);
    expect(normalized.accountId).toEqual(accountId);
    expect(normalized.providerMessageId).toBe("gmail_msg_1001");
    expect(normalized.threadId).toBe("gmail_thread_500");
    expect(normalized.from).toEqual({ name: "Team Lead", address: "lead@company.com" });
    expect(normalized.to).toEqual(["me@company.com"]);
    expect(normalized.subject).toBe("Project Sync");
    expect(normalized.isRead).toBe(false); // UNREAD was in labelIds
    expect(normalized.hasAttachments).toBe(true);
    expect(normalized.sentAt).toBeInstanceOf(Date);
  });
});
