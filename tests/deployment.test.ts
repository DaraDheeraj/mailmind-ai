import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";
import { GmailProviderAdapter } from "@/lib/providers/gmail";
import {
  BACKUP_COLLECTIONS,
  createDatabaseBackup,
  restoreDatabaseBackup,
  verifyBackupArchive,
} from "@/lib/db/backup";

const mockPingDb = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
const mockGetDb = vi.hoisted(() => vi.fn());
const mockParseEnv = vi.hoisted(() => vi.fn());
const mockEnsureIndexes = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@/lib/db/mongodb", () => ({
  pingDb: mockPingDb,
  getDb: mockGetDb,
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    parseEnv: mockParseEnv,
    getEnv: () => ({
      AUTH_GOOGLE_ID: process.env.AUTH_GOOGLE_ID ?? "test-client-id",
      AUTH_GOOGLE_SECRET: process.env.AUTH_GOOGLE_SECRET ?? "test-client-secret",
      GMAIL_REDIRECT_URI: process.env.GMAIL_REDIRECT_URI,
      AUTH_URL: process.env.AUTH_URL,
      VERCEL_URL: process.env.VERCEL_URL,
    }),
  };
});

vi.mock("@/lib/db/indexes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/indexes")>();
  return {
    ...actual,
    ensureIndexes: mockEnsureIndexes,
  };
});

describe("Phase 11 — Gmail OAuth dynamic redirect URI", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.GMAIL_REDIRECT_URI;
    delete process.env.AUTH_URL;
    delete process.env.VERCEL_URL;
    process.env.AUTH_GOOGLE_ID = "test-client-id";
    process.env.AUTH_GOOGLE_SECRET = "test-client-secret";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("prefers explicit constructor redirectUri over environment variables", async () => {
    process.env.GMAIL_REDIRECT_URI = "https://env.example.com/api/accounts/gmail/callback";
    process.env.AUTH_URL = "https://auth.example.com";

    const adapter = new GmailProviderAdapter({
      redirectUri: "https://custom.example.com/api/accounts/gmail/callback",
    });
    const url = new URL(await adapter.createAuthUrl("st", "cc"));
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://custom.example.com/api/accounts/gmail/callback"
    );
  });

  it("falls back through GMAIL_REDIRECT_URI -> AUTH_URL -> VERCEL_URL -> localhost", async () => {
    process.env.GMAIL_REDIRECT_URI = "https://mailmind.prod/api/accounts/gmail/callback";
    let url = new URL(await new GmailProviderAdapter().createAuthUrl("st", "cc"));
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://mailmind.prod/api/accounts/gmail/callback"
    );

    delete process.env.GMAIL_REDIRECT_URI;
    process.env.AUTH_URL = "https://app.mailmind.ai";
    url = new URL(await new GmailProviderAdapter().createAuthUrl("st", "cc"));
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://app.mailmind.ai/api/accounts/gmail/callback"
    );

    delete process.env.AUTH_URL;
    process.env.VERCEL_URL = "mailmind-preview.vercel.app";
    url = new URL(await new GmailProviderAdapter().createAuthUrl("st", "cc"));
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://mailmind-preview.vercel.app/api/accounts/gmail/callback"
    );

    delete process.env.VERCEL_URL;
    url = new URL(await new GmailProviderAdapter().createAuthUrl("st", "cc"));
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/accounts/gmail/callback"
    );
  });
});

describe("Phase 11 — Health check & readiness endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockParseEnv.mockReturnValue({});
    mockPingDb.mockResolvedValue(true);
  });

  it("returns 200 ok with no-store header when DB and env are ready", async () => {
    const { GET } = await import("@/app/api/health/route");
    const res = await GET(new Request("http://localhost:3000/api/health"), {});
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const data = await res.json();
    expect(data.status).toBe("ok");
    expect(data.database).toBe("up");
    expect(data.envConfigured).toBe(true);
    expect(typeof data.dbLatencyMs).toBe("number");
  });

  it("returns 503 degraded when DB ping fails", async () => {
    mockPingDb.mockResolvedValue(false);
    const { GET } = await import("@/app/api/health/route");
    const res = await GET(new Request("http://localhost:3000/api/health"), {});
    expect(res.status).toBe(503);

    const data = await res.json();
    expect(data.status).toBe("degraded");
    expect(data.database).toBe("down");
  });

  it("returns vectorIndexReady and perf metrics when ?deep=1&metrics=1", async () => {
    mockGetDb.mockResolvedValue({
      collection: () => ({
        listSearchIndexes: () => ({
          toArray: async () => [{ name: "email_chunks_vector" }],
        }),
      }),
    });

    const { GET } = await import("@/app/api/health/route");
    const res = await GET(
      new Request("http://localhost:3000/api/health?deep=1&metrics=1"),
      {}
    );
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.vectorIndexReady).toBe(true);
    expect(data.metrics).toBeDefined();
  });
});

describe("Phase 11 — Database backup & checksum-verified restore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function createFakeDb(seed: Record<string, Array<Record<string, unknown>>>) {
    const bulkWriteCalls: Array<{ collection: string; opsCount: number }> = [];
    const db = {
      databaseName: "mailmind_test",
      collection: (name: string) => ({
        find: () => ({
          toArray: async () => seed[name] ?? [],
        }),
        bulkWrite: async (ops: unknown[]) => {
          bulkWriteCalls.push({ collection: name, opsCount: ops.length });
          return { ok: 1 };
        },
      }),
    } as unknown as import("mongodb").Db;

    return { db, bulkWriteCalls };
  }

  it("creates an EJSON archive with valid SHA-256 checksums and detects tampering", async () => {
    const sampleId = new ObjectId();
    const { db } = createFakeDb({
      users: [{ _id: sampleId, email: "user@example.com", createdAt: new Date("2026-01-01T00:00:00Z") }],
    });

    const archive = await createDatabaseBackup(db);
    expect(archive.version).toBe("1.0");
    expect(Object.keys(archive.collections)).toEqual([...BACKUP_COLLECTIONS]);

    const verified = verifyBackupArchive(archive);
    expect(verified.valid).toBe(true);
    expect(verified.totalDocuments).toBe(1);
    expect(verified.errors).toEqual([]);

    // Tamper with payload without updating checksum
    archive.collections.users!.documentsEjson = "[]";
    const tampered = verifyBackupArchive(archive);
    expect(tampered.valid).toBe(false);
    expect(tampered.errors).toContain("Checksum mismatch in 'users'");
  });

  it("performs dry-run verify by default and upserts + restores indexes when apply=true", async () => {
    const { db, bulkWriteCalls } = createFakeDb({
      users: [{ _id: new ObjectId(), email: "a@example.com" }],
      tasks: [{ _id: new ObjectId(), title: "Submit application" }],
    });

    const archive = await createDatabaseBackup(db);

    const dryRun = await restoreDatabaseBackup(db, archive, { apply: false });
    expect(dryRun).toEqual({
      verified: true,
      applied: false,
      totalDocuments: 2,
      restoredCount: 0,
      errors: [],
    });
    expect(bulkWriteCalls).toHaveLength(0);
    expect(mockEnsureIndexes).not.toHaveBeenCalled();

    const applied = await restoreDatabaseBackup(db, archive, { apply: true });
    expect(applied).toEqual({
      verified: true,
      applied: true,
      totalDocuments: 2,
      restoredCount: 2,
      errors: [],
    });
    expect(bulkWriteCalls).toHaveLength(2);
    expect(mockEnsureIndexes).toHaveBeenCalledTimes(1);
  });
});
