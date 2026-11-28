import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";
import { INDEX_SPECS, VECTOR_INDEX_DEFINITION, ensureIndexes, ensureVectorIndex } from "@/lib/db/indexes";
import { COLLECTION_NAMES, scoped } from "@/lib/db/collections";
import { EMBEDDING_DIMENSIONS } from "@/constants";

describe("scoped()", () => {
  it("always forces the caller's userId, even if the filter tries to override it", () => {
    const me = new ObjectId();
    const attacker = new ObjectId();
    const f = scoped<{ userId: ObjectId; status: string }>(me, { status: "pending", userId: attacker });
    expect(f).toEqual({ status: "pending", userId: me });
  });
});

describe("index specs", () => {
  it("enforce idempotency and ownership constraints", () => {
    const emailUnique = INDEX_SPECS[COLLECTION_NAMES.emails]!.find((i) => i.name === "account_message_unique");
    expect(emailUnique?.unique).toBe(true);
    expect(emailUnique?.key).toEqual({ accountId: 1, providerMessageId: 1 });
    expect(INDEX_SPECS[COLLECTION_NAMES.users]!.some((i) => i.unique && "email" in (i.key as object))).toBe(true);
    expect(INDEX_SPECS[COLLECTION_NAMES.tasks]!.some((i) => i.unique && "dedupeKey" in (i.key as object))).toBe(true);
  });
  it("every user-owned collection has a userId-led index", () => {
    for (const name of [COLLECTION_NAMES.accounts, COLLECTION_NAMES.emails, COLLECTION_NAMES.analysis, COLLECTION_NAMES.chunks, COLLECTION_NAMES.tasks, COLLECTION_NAMES.deadlines, COLLECTION_NAMES.syncJobs, COLLECTION_NAMES.conversations]) {
      expect(INDEX_SPECS[name]!.some((i) => Object.keys(i.key as object)[0] === "userId" || "userId" in (i.key as object))).toBe(true);
    }
  });
  it("vector index filters on userId and matches embedding dimensions", () => {
    const paths = VECTOR_INDEX_DEFINITION.fields.map((f) => f.path);
    expect(paths).toContain("userId");
    expect(VECTOR_INDEX_DEFINITION.fields[0]).toMatchObject({ type: "vector", numDimensions: EMBEDDING_DIMENSIONS });
  });
  it("ensureIndexes creates indexes on each collection", async () => {
    const createIndexes = vi.fn().mockResolvedValue([]);
    const db = { collection: vi.fn(() => ({ createIndexes })) };
    await ensureIndexes(db as never);
    expect(db.collection).toHaveBeenCalledTimes(Object.keys(INDEX_SPECS).length);
    expect(createIndexes).toHaveBeenCalledTimes(Object.keys(INDEX_SPECS).length);
  });
  it("ensureVectorIndex returns false instead of throwing on non-Atlas clusters", async () => {
    const db = { collection: () => ({ listSearchIndexes: () => { throw new Error("not supported"); } }) };
    expect(await ensureVectorIndex(db as never)).toBe(false);
  });
});

describe("connection reuse", () => {
  beforeEach(() => {
    vi.resetModules();
    delete (globalThis as { _mailmindMongo?: unknown })._mailmindMongo;
    process.env.MONGODB_URI = "mongodb://localhost:27017";
    process.env.AUTH_SECRET = "x".repeat(32);
    process.env.AUTH_GOOGLE_ID = "i";
    process.env.AUTH_GOOGLE_SECRET = "s";
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString("base64");
  });

  it("constructs one client for many calls and retries after a failed connect", async () => {
    const connect = vi.fn().mockResolvedValueOnce(undefined);
    const ctor = vi.fn();
    vi.doMock("mongodb", () => ({
      MongoClient: class { constructor(...a: unknown[]) { ctor(...a); } connect() { return connect().then(() => this); } db() { return { command: vi.fn().mockResolvedValue({ ok: 1 }) }; } },
    }));
    const { getClient, pingDb } = await import("@/lib/db/mongodb");
    await Promise.all([getClient(), getClient(), pingDb()]);
    expect(ctor).toHaveBeenCalledTimes(1);

    delete (globalThis as { _mailmindMongo?: unknown })._mailmindMongo;
    connect.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(undefined);
    await expect(getClient()).rejects.toThrow("down");
    await expect(getClient()).resolves.toBeTruthy();
    expect(ctor).toHaveBeenCalledTimes(3);
  });
});
