import fs from "node:fs";
import path from "node:path";
import { getClient, getDb } from "../lib/db/mongodb";
import { createDatabaseBackup } from "../lib/db/backup";

async function main() {
  const outArg = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath =
    outArg ?? path.resolve(process.cwd(), "backups", `mailmind-backup-${stamp}.json`);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const db = await getDb();
  const archive = await createDatabaseBackup(db);
  fs.writeFileSync(outPath, JSON.stringify(archive, null, 2), "utf8");

  let total = 0;
  for (const [name, col] of Object.entries(archive.collections)) {
    total += col.count;
    console.log(` - ${name}: ${col.count} docs (sha256:${col.checksum.slice(0, 12)}...)`);
  }

  console.log(`Backup written successfully (${total} total docs) -> ${outPath}`);
  await (await getClient()).close();
}

main().catch((err) => {
  console.error("Backup failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

