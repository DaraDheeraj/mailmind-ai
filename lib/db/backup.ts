import crypto from "crypto";
import type { AnyBulkWriteOperation, Db, Document } from "mongodb";
import { EJSON } from "bson";
import { COLLECTION_NAMES } from "@/lib/db/collections";
import { ensureIndexes } from "@/lib/db/indexes";

export const BACKUP_COLLECTIONS = [
  COLLECTION_NAMES.users,
  COLLECTION_NAMES.accounts,
  COLLECTION_NAMES.emails,
  COLLECTION_NAMES.analysis,
  COLLECTION_NAMES.chunks,
  COLLECTION_NAMES.tasks,
  COLLECTION_NAMES.deadlines,
  COLLECTION_NAMES.notifications,
  COLLECTION_NAMES.syncJobs,
  COLLECTION_NAMES.conversations,
  COLLECTION_NAMES.audit,
] as const;

export interface BackupCollectionData {
  count: number;
  checksum: string;
  documentsEjson: string;
}

export interface DatabaseBackupArchive {
  version: "1.0";
  createdAt: string;
  database: string;
  collections: Record<string, BackupCollectionData>;
}

export function computeChecksum(payload: string): string {
  return crypto.createHash("sha256").update(payload).digest("hex");
}

/**
 * Creates a deterministic, EJSON-serialized backup archive of all application collections.
 */
export async function createDatabaseBackup(db: Db): Promise<DatabaseBackupArchive> {
  const collections: Record<string, BackupCollectionData> = {};

  for (const name of BACKUP_COLLECTIONS) {
    const docs = await db.collection(name).find({}).toArray();
    const documentsEjson = EJSON.stringify(docs);
    collections[name] = {
      count: docs.length,
      checksum: computeChecksum(documentsEjson),
      documentsEjson,
    };
  }

  return {
    version: "1.0",
    createdAt: new Date().toISOString(),
    database: db.databaseName,
    collections,
  };
}

/**
 * Verifies archive schema, expected collection coverage, and SHA-256 checksums.
 */
export function verifyBackupArchive(archive: DatabaseBackupArchive): {
  valid: boolean;
  totalDocuments: number;
  errors: string[];
} {
  const errors: string[] = [];
  let totalDocuments = 0;

  if (archive?.version !== "1.0" || !archive.collections || typeof archive.collections !== "object") {
    return { valid: false, totalDocuments: 0, errors: ["Invalid backup archive header"] };
  }

  for (const name of BACKUP_COLLECTIONS) {
    const col = archive.collections[name];
    if (!col) {
      errors.push(`Missing collection '${name}'`);
      continue;
    }

    const expectedChecksum = computeChecksum(col.documentsEjson);
    if (col.checksum !== expectedChecksum) {
      errors.push(`Checksum mismatch in '${name}'`);
      continue;
    }

    try {
      const parsed = EJSON.parse(col.documentsEjson) as unknown[];
      if (!Array.isArray(parsed) || parsed.length !== col.count) {
        errors.push(`Document count mismatch in '${name}'`);
      } else {
        totalDocuments += parsed.length;
      }
    } catch {
      errors.push(`Malformed EJSON payload in '${name}'`);
    }
  }

  return {
    valid: errors.length === 0,
    totalDocuments,
    errors,
  };
}

/**
 * Verifies checksums and optionally restores documents idempotently by `_id`, then ensures indexes.
 */
export async function restoreDatabaseBackup(
  db: Db,
  archive: DatabaseBackupArchive,
  options: { apply?: boolean } = {}
): Promise<{
  verified: boolean;
  applied: boolean;
  totalDocuments: number;
  restoredCount: number;
  errors: string[];
}> {
  const verification = verifyBackupArchive(archive);
  if (!verification.valid) {
    return {
      verified: false,
      applied: false,
      totalDocuments: verification.totalDocuments,
      restoredCount: 0,
      errors: verification.errors,
    };
  }

  if (!options.apply) {
    return {
      verified: true,
      applied: false,
      totalDocuments: verification.totalDocuments,
      restoredCount: 0,
      errors: [],
    };
  }

  let restoredCount = 0;
  for (const name of BACKUP_COLLECTIONS) {
    const col = archive.collections[name]!;
    const docs = EJSON.parse(col.documentsEjson) as Document[];
    if (docs.length === 0) continue;

    const ops: AnyBulkWriteOperation<Document>[] = docs.map((doc) => ({
      updateOne: {
        filter: { _id: doc._id } as Record<string, unknown>,
        update: { $set: doc },
        upsert: true,
      },
    }));

    await db.collection(name).bulkWrite(ops, { ordered: false });
    restoredCount += docs.length;
  }

  await ensureIndexes(db);

  return {
    verified: true,
    applied: true,
    totalDocuments: verification.totalDocuments,
    restoredCount,
    errors: [],
  };
}
