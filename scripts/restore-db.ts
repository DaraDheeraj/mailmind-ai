import fs from "node:fs";
import path from "node:path";
import { getClient, getDb } from "../lib/db/mongodb";
import { restoreDatabaseBackup, type DatabaseBackupArchive } from "../lib/db/backup";

async function main() {
  const fileArg = process.argv.find((a) => a.startsWith("--file="))?.slice(7);
  const apply = process.argv.includes("--apply");

  if (!fileArg) {
    console.error("Usage: npm run db:restore -- --file=backups/mailmind-backup-....json [--apply]");
    process.exit(1);
  }

  const filePath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(filePath)) {
    console.error(`Backup file not found: ${filePath}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(filePath, "utf8");
  const archive = JSON.parse(raw) as DatabaseBackupArchive;

  const db = await getDb();
  const res = await restoreDatabaseBackup(db, archive, { apply });

  if (!res.verified) {
    console.error("Backup verification FAILED:", res.errors.join("; "));
    process.exit(1);
  }

  console.log(
    res.applied
      ? `Restore applied (${res.restoredCount} docs upserted and indexes ensured).`
      : `Dry-run restore verification PASSED (${res.totalDocuments} docs checksum-verified; pass --apply to write).`
  );

  await (await getClient()).close();
}

main().catch((err) => {
  console.error("Restore failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

