# MailMind AI — Production Deployment & Disaster Recovery Runbook

## 1. Vercel Deployment Setup
1. Connect repository or deploy with Vercel CLI (`vercel login && vercel --prod`).
2. `vercel.json` configures extended serverless execution windows (`60s`) for `/api/inngest`, `/api/search/reindex`, and `/api/user/export`.
3. Configure **Production Environment Variables** in Vercel Project Settings:
   - `MONGODB_URI` (MongoDB Atlas SRV string with least-privilege DB user)
   - `MONGODB_DB=mailmind`
   - `AUTH_SECRET` (32+ char random secret)
   - `AUTH_TRUST_HOST=true`
   - `AUTH_URL=https://<your-production-domain>`
   - `AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET`
   - `TOKEN_ENCRYPTION_KEY` (32-byte base64 AES-256-GCM master key; never store in DB)
   - `INNGEST_EVENT_KEY` & `INNGEST_SIGNING_KEY` (from Inngest Cloud)
   - `LOG_LEVEL=info`

## 2. Google Cloud OAuth Console
Add the production authorized redirect URIs to your Google OAuth Web Client:
- `https://<your-production-domain>/api/auth/callback/google` (Auth.js user login)
- `https://<your-production-domain>/api/accounts/gmail/callback` (Gmail mailbox connection)

## 3. MongoDB Atlas Setup & Index Sync
- Ensure Atlas Network Access allows Vercel egress (`0.0.0.0/0` or Vercel Static IPs).
- Sync standard, compound, and vector search (`email_chunks_vector`) indexes:
  ```powershell
  npm run db:indexes
  npm run preflight
  ```

## 4. Inngest Cloud Sync
1. Deploy app to Vercel.
2. In Inngest Cloud Dashboard, register app sync URL: `https://<your-production-domain>/api/inngest`.
3. Verify registered functions: `system-ping`, `email-sync-initial`, `email-sync-incremental`, `email-analyze-batch`, `email-analyze-single`, `email-embed-batch`, `scheduled-reminder-check`, `user-reminder-check`.

## 5. Health Checks, Monitoring & Error Recovery
- **Readiness probe:** `GET /api/health`
- **Deep DB + Vector Search readiness:** `GET /api/health?deep=1`
- **Rolling latency metrics (p95 / slow warnings):** `GET /api/health?metrics=1`
- Structured redacted JSON logs emit `perf.slow_operation` warnings (`>= 500ms`) and `api.error` events without exposing credentials or email bodies.

## 6. Database Backups & Restore Verification
- Enable **MongoDB Atlas Continuous Cloud Backup** (Point-in-Time Recovery) in Atlas Cluster Settings for automated infrastructure snapshots.
- Logical EJSON snapshot + SHA-256 checksum verification:
  ```powershell
  # Create checksum-verified backup archive (gitignored under backups/)
  npm run db:backup

  # Dry-run checksum & schema verification
  npm run db:restore -- --file=backups/<archive>.json

  # Apply idempotent restore + ensure indexes
  npm run db:restore -- --file=backups/<archive>.json --apply
  ```

