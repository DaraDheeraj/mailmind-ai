import { parseEnv } from "../lib/env";
import { getClient, getDb, pingDb } from "../lib/db/mongodb";
import { COLLECTION_NAMES } from "../lib/db/collections";
import { INDEX_SPECS, VECTOR_INDEX_NAME } from "../lib/db/indexes";

async function main() {
  console.log("Running MailMind AI production readiness preflight...");

  // 1. Validate core environment variables (never log secret values)
  const env = parseEnv(process.env);
  console.log("[PASS] Core environment schema validated.");

  const warnings: string[] = [];
  if (!env.INNGEST_EVENT_KEY) warnings.push("INNGEST_EVENT_KEY is unset (required on Vercel for Inngest Cloud).");
  if (!env.INNGEST_SIGNING_KEY) warnings.push("INNGEST_SIGNING_KEY is unset (required on Vercel webhook verification).");
  if (!process.env.AUTH_URL || process.env.AUTH_URL.includes("localhost")) {
    warnings.push("AUTH_URL is missing or points to localhost; set https://<your-domain>.vercel.app in Vercel.");
  }

  // 2. Verify MongoDB Atlas connectivity
  const dbOk = await pingDb();
  if (!dbOk) {
    throw new Error("MongoDB Atlas ping failed. Verify MONGODB_URI and Atlas Network Access.");
  }
  console.log("[PASS] MongoDB Atlas ping succeeded.");

  // 3. Verify all collection indexes exist
  const db = await getDb();
  for (const [colName, specs] of Object.entries(INDEX_SPECS)) {
    const existing = await db.collection(colName).indexes();
    const existingNames = new Set(existing.map((i) => i.name));
    const missing = specs.filter((s) => s.name && !existingNames.has(s.name));
    if (missing.length > 0) {
      throw new Error(`Collection '${colName}' missing indexes: ${missing.map((m) => m.name).join(", ")}. Run npm run db:indexes.`);
    }
  }
  console.log(`[PASS] All standard/compound indexes verified across ${Object.keys(INDEX_SPECS).length} collections.`);

  // 4. Check Atlas Vector Search index
  try {
    const vectorIndexes = await db
      .collection(COLLECTION_NAMES.chunks)
      .listSearchIndexes(VECTOR_INDEX_NAME)
      .toArray();
    if (vectorIndexes.length > 0) {
      console.log(`[PASS] Atlas Vector Search index '${VECTOR_INDEX_NAME}' is present.`);
    } else {
      warnings.push(`Atlas Vector Search index '${VECTOR_INDEX_NAME}' not found. Run npm run db:indexes.`);
    }
  } catch {
    warnings.push("Could not query Atlas listSearchIndexes (normal only on non-Atlas MongoDB).");
  }

  await (await getClient()).close();

  if (warnings.length > 0) {
    console.log("\nProduction deployment warnings:");
    for (const w of warnings) console.log(` - [WARN] ${w}`);
  } else {
    console.log("\nAll production checks passed with 0 warnings.");
  }
}

main().catch((err) => {
  console.error("[FAIL]", err instanceof Error ? err.message : err);
  process.exit(1);
});

