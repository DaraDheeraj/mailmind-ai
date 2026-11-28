# MailMind AI

> **AI-powered email management platform** — connects your Gmail, syncs emails in the background, runs NLP analysis on every message, and gives you a smart unified inbox with semantic search and an AI assistant that answers questions about your emails.

Built with **Next.js 16 (App Router)** · **TypeScript** · **Tailwind CSS v4** · **MongoDB Atlas + Vector Search** · **Auth.js v5** · **Inngest** · **Vercel**

---

## ✨ Features

### 📬 Smart Unified Inbox
- Real emails from your Gmail — no mock data
- Category badges: `Important`, `Deadlines`, `Jobs & Career`, `Education`, `Meetings`, `Finance`, `Promotions`, `Personal`, `Spam`, `General`
- Priority levels (`Critical`, `High`, `Normal`, `Low`) with importance scores
- AI-generated executive summary for each email
- Sentiment indicator, reply-required flag, and spam/phishing alerts
- Filter by category, priority, account, or unread; full-text search; sort by date or importance
- Cursor pagination ("Load more") and responsive split-pane layout
- Automatic read-marking with optimistic updates

### 🔍 AI Email Detail View
- Full email headers (`From`, `To`, `Cc`, sent date)
- Executive summary + key facts
- Extracted tasks and action items (with evidence spans)
- Detected deadlines and due dates
- Named entities (money amounts, URLs, contacts, organisations)
- Collapsible quoted thread history
- One-click Re-analyse button

### 🧠 Semantic Search & RAG Assistant
- Ask natural-language questions: *"When is my interview?"*, *"Find internship emails"*, *"What invoices are due this month?"*
- 384-d semantic vector search powered by MongoDB Atlas Vector Search
- Grounded answers with numbered `[1]` `[2]` citations linking back to the original email
- Persistent conversation history
- Exact cosine-similarity fallback when Atlas Vector Search is unavailable

### ✅ Tasks & Deadlines Dashboard
- Tasks automatically extracted from every analysed email
- Pending / Completed / Overdue views
- Due dates, priority, status toggles
- Automated deadline reminder notifications via Inngest

### 🔔 Notifications
- In-app notification centre with unread count
- Automated reminders for approaching deadlines
- Timezone-aware scheduling (IST / UTC / local)

### 🔒 Security & Privacy
- Google OAuth 2.0 with PKCE — minimal `gmail.readonly` scope only
- OAuth tokens encrypted at rest with AES-256-GCM
- Every API endpoint enforces strict per-user tenant isolation
- Input validation (Zod) on all routes
- Rate limiting per user/IP; same-origin CSRF protection on mutations
- Sensitive data never logged (tokens, email body content)
- Account data export (`GET /api/user/export`) and full deletion (`DELETE /api/user/me`)
- Audit event log for all security-relevant actions

### 📊 Performance
- MongoDB compound indexes on all hot query paths
- LRU + TTL embedding cache (5 min, 256 entries)
- Bounded concurrency for sync and analysis workers
- Rolling p95 latency metrics at `/api/health?metrics=1`
- Production build: 36 routes, Turbopack, 0 TypeScript errors

---

## 🏗️ Architecture

```
Browser (Next.js App Router — React 19)
    │
    ├── /inbox, /search, /chat, /tasks, /settings, /categories
    │
    └── REST APIs (Next.js Route Handlers — Vercel Serverless)
            │
            ├── Auth: Auth.js v5 (Edge JWT, Google OAuth)
            ├── Database: MongoDB Atlas (mongoose-free, native driver)
            ├── Background Jobs: Inngest v4 (durable workflows)
            │       ├── email/sync.initial  — initial Gmail sync
            │       ├── email/sync.incremental — delta sync
            │       ├── email/analyze.batch — NLP pipeline
            │       ├── email/embed.batch — vector indexing
            │       └── reminders.scan — deadline notifications
            └── AI/NLP: local heuristic models (zero API cost)
                    ├── Category classifier (10 classes)
                    ├── Priority scorer
                    ├── Deadline & date extractor
                    ├── Task & action-item extractor
                    ├── Named entity extractor
                    ├── Sentiment analyser
                    ├── Spam & phishing detector
                    └── Extractive summariser
```

---

## 🗂️ Project Structure

```
mailmind-ai/
├── app/                        # Next.js App Router pages & API routes
│   ├── (app)/                  # Authenticated pages (inbox, chat, tasks…)
│   ├── (auth)/                 # Login page
│   └── api/                    # REST API route handlers
├── components/                 # React UI components
│   ├── email/                  # Inbox, email detail, account list
│   ├── chat/                   # RAG assistant
│   ├── search/                 # Semantic search view
│   ├── tasks/                  # Task manager
│   └── ui/                     # Shared design-system components
├── lib/                        # Core application logic
│   ├── analysis/               # AI analysis service
│   ├── cache/                  # LRU + TTL cache
│   ├── db/                     # MongoDB client, collections, indexes, backup
│   ├── models/                 # NLP models (classifier, deadlines, tasks…)
│   ├── perf/                   # Metrics, concurrency helpers
│   ├── providers/              # Gmail OAuth adapter
│   ├── rag/                    # Chunker, embeddings, retrieval, generator
│   ├── security/               # Rate limiter, audit log, privacy controls
│   └── sync/                   # Email normaliser & deduplicator
├── workers/                    # Inngest background job handlers
├── scripts/                    # CLI utilities (indexes, backup, restore, preflight)
├── tests/                      # Vitest test suite (19 files, 123 tests)
├── docs/                       # Deployment runbook
├── types/                      # Shared TypeScript types
├── vercel.json                 # Vercel serverless config
└── .env.example                # Environment variable template
```

---

## 🚀 Getting Started (Local — Windows / PowerShell)

### Prerequisites
- Node.js 20+
- MongoDB Atlas cluster with Vector Search enabled (free M0 tier works)
- Google Cloud project with Gmail API + OAuth 2.0 credentials

### 1 — Clone & install

```powershell
git clone https://github.com/DaraDheeraj/mailmind-ai.git
cd mailmind-ai
npm install
```

### 2 — Configure environment

```powershell
Copy-Item .env.example .env.local
# Open .env.local and fill in every variable (see the comments inside)
```

Required variables:

| Variable | Description |
|---|---|
| `MONGODB_URI` | MongoDB Atlas connection string |
| `AUTH_SECRET` | Random 32+ char secret for Auth.js sessions |
| `AUTH_GOOGLE_ID` | Google OAuth client ID |
| `AUTH_GOOGLE_SECRET` | Google OAuth client secret |
| `TOKEN_ENCRYPTION_KEY` | 32-byte hex key for AES-256-GCM token encryption |
| `AUTH_URL` | Your app URL (`http://localhost:3000` locally) |

### 3 — Create database indexes

```powershell
npm run db:indexes
# Creates all standard + compound indexes and the Atlas Vector Search index
```

### 4 — Run the development server

```powershell
# Terminal 1 — Next.js dev server
npm run dev

# Terminal 2 — Inngest background job runner (required for email sync & analysis)
npm run inngest:dev
```

Open **http://localhost:3000** — sign in with Google, connect your Gmail account, and watch emails sync and get analysed automatically.

---

## 🧪 Tests

```powershell
npm run typecheck     # TypeScript strict check (0 errors expected)
npm test              # Vitest — 19 test files, 123 tests
```

| Test file | What it covers |
|---|---|
| `providers.test.ts` | OAuth PKCE, state generation, credential encryption |
| `accounts.test.ts` | Accounts API — connect, list, disconnect |
| `sync.test.ts` | Email normaliser, deduplicator |
| `emails-api.test.ts` | Emails API — pagination, search, filters, read state |
| `models.test.ts` | All 8 NLP models + pipeline orchestrator |
| `analysis-api.test.ts` | Analysis API — GET, POST rerun, batch, stats |
| `inbox-ui.test.ts` | Inbox UI — empty states, badges, detail view |
| `rag.test.ts` | Chunker, embeddings, retrieval, generator |
| `rag-api.test.ts` | Search & chat APIs, reindex, citations |
| `tasks-api.test.ts` | Tasks & deadlines API |
| `notifications-reminders.test.ts` | Notification API, reminder scheduling |
| `security.test.ts` | Rate limiting, audit log, data export & deletion |
| `performance.test.ts` | NLP benchmarks, cache speedup, vector scan |
| `deployment.test.ts` | OAuth redirect URI fallback, health endpoint, backup/restore |
| `api.test.ts` | `apiHandler` error mapping, CSRF protection |
| `db.test.ts` | MongoDB scoped helpers, tenant isolation |
| `env.test.ts` | Environment schema validation |
| `crypto.test.ts` | AES-256-GCM round-trip, tamper detection |
| `logger.test.ts` | Log redaction of sensitive fields |

---

## 🛠️ Useful Scripts

```powershell
npm run dev           # Start Next.js dev server
npm run inngest:dev   # Start Inngest local runner (background jobs)
npm run build         # Production build (Turbopack)
npm run typecheck     # TypeScript strict check
npm test              # Run all tests
npm run db:indexes    # Create/update all MongoDB indexes
npm run db:backup     # Export all collections to backups/ (EJSON + SHA-256 checksums)
npm run db:restore    # Dry-run verify backup (add --apply to restore)
npm run preflight     # Production readiness check (env + Atlas + indexes)
```

---

## ☁️ Deploying to Vercel

See [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md) for the full step-by-step guide. Quick summary:

1. `vercel login` then `vercel --prod`
2. Set all env vars in the Vercel dashboard (same as `.env.example`, plus `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`)
3. Add `https://<your-domain>.vercel.app/api/accounts/gmail/callback` as an Authorised Redirect URI in Google Cloud Console
4. Connect the Vercel project to Inngest Cloud
5. Verify: `GET https://<your-domain>.vercel.app/api/health?deep=1` → `{"status":"ok","database":"up","vectorIndexReady":true}`

---

## 🔑 Environment Variables Reference

See [`.env.example`](.env.example) for the full annotated template.

> **Never commit `.env.local`** — it is gitignored. Never share your `TOKEN_ENCRYPTION_KEY` or OAuth secrets.

---

## 📄 License

This project is for personal / portfolio use. All rights reserved.

---

## 👤 Author

**Dheeraj Dara** — [github.com/DaraDheeraj](https://github.com/DaraDheeraj)
