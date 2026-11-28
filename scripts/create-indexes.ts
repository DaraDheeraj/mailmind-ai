import { getDb, getClient } from "../lib/db/mongodb";
import { ensureIndexes, ensureVectorIndex } from "../lib/db/indexes";

async function main() {
  const db = await getDb();
  await ensureIndexes(db);
  console.log("Standard indexes ensured.");
  const vector = await ensureVectorIndex(db);
  console.log(vector ? "Vector search index ensured (may take a minute to become queryable)." : "Vector index NOT created (needs an Atlas cluster with Search enabled). Create it in the Atlas UI using VECTOR_INDEX_DEFINITION in lib/db/indexes.ts.");
  await (await getClient()).close();
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
