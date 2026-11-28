import { NextResponse } from "next/server";
import type { ObjectId } from "mongodb";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";

export const dynamic = "force-dynamic";

/**
 * GET /api/chat/history
 * Returns the latest conversation messages with hydrated clickable source citations.
 */
export const GET = apiHandler(async () => {
  const { userId } = await requireUser();
  const { conversations, emails } = await getCollections();

  const latestConv = await conversations.findOne(scoped(userId), {
    sort: { updatedAt: -1 },
  });

  if (!latestConv) {
    return NextResponse.json({ conversationId: null, messages: [] });
  }

  // Batch-load referenced source emails scoped strictly to userId
  const allSourceIds: ObjectId[] = [];
  const seen = new Set<string>();
  for (const m of latestConv.messages) {
    for (const eid of m.sourceEmailIds || []) {
      const key = eid.toString();
      if (!seen.has(key)) {
        seen.add(key);
        allSourceIds.push(eid);
      }
    }
  }

  const sourceEmails =
    allSourceIds.length > 0 && emails
      ? await emails
          .find(scoped(userId, { _id: { $in: allSourceIds } }), {
            projection: { _id: 1, subject: 1, from: 1, sentAt: 1 },
          })
          .toArray()
      : [];

  const emailMap = new Map(sourceEmails.map((e) => [e._id.toString(), e]));

  return NextResponse.json({
    conversationId: latestConv._id.toString(),
    title: latestConv.title,
    messages: latestConv.messages.map((m) => ({
      role: m.role,
      content: m.content,
      at: m.at.toISOString(),
      sourceEmailCount: m.sourceEmailIds.length,
      citations: (m.sourceEmailIds || [])
        .map((eid) => {
          const email = emailMap.get(eid.toString());
          if (!email) return null;
          return {
            emailId: email._id.toString(),
            subject: email.subject || "Untitled Email",
            sender: email.from?.name || email.from?.address || "Unknown",
            sentAt: email.sentAt.toISOString(),
            relevanceScore: 1,
          };
        })
        .filter((c): c is NonNullable<typeof c> => c !== null),
    })),
  });
});
