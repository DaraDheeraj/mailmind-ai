import { MongoClient, type Db } from "mongodb";
import { getEnv } from "@/lib/env";

/**
 * Reusable connection for serverless: the client is cached on globalThis so
 * dev hot-reloads and warm Vercel invocations reuse one pool.
 */
const g = globalThis as unknown as { _mailmindMongo?: Promise<MongoClient> };

export function getClient(): Promise<MongoClient> {
  if (!g._mailmindMongo) {
    const client = new MongoClient(getEnv().MONGODB_URI, {
      maxPoolSize: 10,
      minPoolSize: 0,
      maxIdleTimeMS: 60_000,
      serverSelectionTimeoutMS: 8_000,
      appName: "mailmind-ai",
    });
    g._mailmindMongo = client.connect().catch((err) => {
      g._mailmindMongo = undefined; // allow retry on next call
      throw err;
    });
  }
  return g._mailmindMongo;
}

export async function getDb(): Promise<Db> {
  return (await getClient()).db(getEnv().MONGODB_DB);
}

export async function pingDb(): Promise<boolean> {
  try {
    await (await getDb()).command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}
