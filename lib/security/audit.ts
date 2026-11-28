import { ObjectId } from "mongodb";
import { getCollections } from "@/lib/db/collections";
import { logger } from "@/lib/logger";

export async function logAuditEvent(
  userId: ObjectId | null,
  action: string,
  resource?: string,
  meta?: Record<string, string | number | boolean | null>
): Promise<void> {
  try {
    const { audit } = await getCollections();
    await audit.insertOne({
      _id: new ObjectId(),
      userId,
      action,
      resource,
      meta,
      at: new Date(),
    });
    logger.info("security.audit_event", { userId: userId?.toString(), action, resource });
  } catch (err) {
    logger.warn("security.audit_log_failed", { action, err });
  }
}

