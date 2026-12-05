# MailMind AI - Development Progress

Last updated: 2026-12-05

## Overview & Architecture Baseline
- **Application Type:** Serverless smart email management platform
- **Stack:** Next.js 16 (App Router), React 19, TypeScript (Strict), Tailwind CSS v4, MongoDB Atlas (Database + Vector Search), Auth.js v5 (Edge JWT), Inngest v4, Vercel Serverless.
- **Provider Adapter Architecture:** Decoupled OAuth / IMAP adapters with minimal read privileges, PKCE, state protection, and authenticated AES-256-GCM encryption for credentials at rest.
- **FastAPI Clarification:** Python FastAPI from early SRS proposals is completely superseded by the Next.js Serverless + Inngest v4 architecture as documented in the Complete Roadmap and architecture blueprint.

---

## Phase 1 — Foundation: FULLY VERIFIED

### Verification Summary
| Area | Evidence | Status |
|---|---|---|
| TypeScript Strict Config | `npm run typecheck` clean (0 errors) | FULLY VERIFIED |
| Production Build | `npm run build` succeeds cleanly with Turbopack | FULLY VERIFIED |
| Env Validation (Zod) | Schema validation rejects malformed configs | FULLY VERIFIED |
| Secret Cryptography | AES-256-GCM round-trip, tampering & bad key detection | FULLY VERIFIED |
| Log Redaction | Sensitive credentials and body contents masked in structured logs | FULLY VERIFIED |
| API Error Handler | Maps AppError, Zod, and system exceptions to RFC 7807 JSON with request IDs | FULLY VERIFIED |
| Database & Collections | Collections strongly typed; `scoped()` enforces tenant isolation | FULLY VERIFIED |
| Atlas Indexes | `scripts/create-indexes.ts` applied all standard indexes to MongoDB Atlas | FULLY VERIFIED |
| Atlas Vector Search Index | `email_chunks_vector` (384 dims, cosine similarity) registered on Atlas | FULLY VERIFIED |
| Route Protection Proxy | Edge proxy guards private routes; redirects unauthenticated traffic to `/login` | FULLY VERIFIED |

---

## Phase 2 — Email Provider Integration: FULLY VERIFIED

### Implemented Capabilities
- **Provider Adapter Interface (`lib/providers/types.ts`):** Defines contract for authentication, token refresh, profile discovery, token revocation, message pagination, and full message retrieval.
- **Gmail Provider Adapter (`lib/providers/gmail.ts`):**
  - OAuth 2.0 flow with PKCE (`code_verifier` / `code_challenge` via S256).
  - Scope isolation: requests only `https://www.googleapis.com/auth/gmail.readonly` for mailbox access (minimal privilege).
  - Token exchange & automatic refresh with Google OAuth endpoint.
  - Profile retrieval from Gmail API (`/users/me/profile`).
  - Google API error mapping (401 invalid grant -> `UNAUTHORIZED` reauth, 429 -> `RATE_LIMITED`, network -> `SERVICE_UNAVAILABLE`).
  - Full MIME multipart parser and message fetcher.
  - Remote token revocation on disconnect.
- **Credential Security (`lib/providers/credentials.ts`):**
  - Authenticated AES-256-GCM encryption of stored tokens using master `TOKEN_ENCRYPTION_KEY`.
  - Automatic `getFreshAccessToken()` resolving tokens and transparently refreshing expiring tokens (>5m window).
  - Disconnect and revoke workflow with database state synchronization.
- **REST API Endpoints:**
  - `GET /api/accounts`: Lists connected accounts for the authenticated user (credentials strictly omitted).
  - `POST /api/accounts/gmail/connect`: Generates PKCE & state tokens, sets HTTP-only secure cookies, returns Google OAuth URL.
  - `GET /api/accounts/gmail/callback`: Validates state and PKCE, exchanges code for tokens, retrieves email address, encrypts credentials, upserts `connected_accounts` collection, triggers initial background sync event via Inngest.
  - `DELETE /api/accounts/[id]`: Revokes OAuth tokens remotely and marks account disconnected.
  - `PATCH /api/accounts/[id]`: Updates sync configuration.
- **Connected Accounts Management UI:**
  - `components/email/account-list.tsx`: Interactive client component with provider badges, connection statuses, disconnect, and reconnect actions.
  - `app/(app)/settings/page.tsx`: Full account management dashboard with query feedback alerts.
- **Tests Executed:** `tests/providers.test.ts` (4 tests), `tests/accounts.test.ts` (5 tests).

---

## Phase 3 — Email Synchronization Engine: FULLY VERIFIED

### Implemented Capabilities
- **Normalizer & Content Parser (`lib/sync/normalizer.ts`):**
  - `cleanHtml()`: Strips scripts, styles, tracking pixels, converts linebreaks (`<br>`, `<p>`, `<div>`), and decodes entities.
  - `separateQuotedHistory()`: Identifies quoted replies and thread history, leaving clean new content for AI analysis.
  - `parseAddressHeader()` & `parseAddressList()`: Robust RFC 2822 email address and display name extraction.
  - `normalizeEmail()`: Transforms provider raw message payload into standard `EmailDoc` schema.
- **Deduplication Engine (`lib/sync/deduplicator.ts`):**
  - Atomic upsert on compound unique index `{ accountId, providerMessageId }`.
  - Distinguishes new messages vs updates to read state/labels.
- **Durable Inngest Workflows (`workers/email-sync.ts`):**
  - `email/sync.initial`: Bounded batch fetching (25 messages per step), cursor checkpoints in `sync_jobs`, recursive batch scheduling, and automatic queueing of `email/analyze.batch` for new messages.
  - `email/sync.incremental`: Delta synchronization for top incoming messages.
- **REST API Endpoints:**
  - `GET /api/emails`: Keyset cursor pagination on `sentAt`, filtering by account, AI category, priority, and read state. Includes AI analysis payload.
  - `GET /api/emails/[id]`: Retrieves full email body, AI analysis, extracted tasks, and deadlines.
  - `POST /api/accounts/[id]/sync`: Triggers manual synchronization run.
- **Tests Executed:** `tests/sync.test.ts` (4 tests), `tests/emails-api.test.ts` (4 tests).
- **Cumulative Test Results:** 9 test files, 37/37 passing.

---

## Phase 4 — AI/ML Models: FULLY VERIFIED

### Implemented Capabilities
- **Model Shared Types & Contracts (`lib/models/types.ts` & `lib/models/index.ts`):**
  - Strongly typed contracts for all model inputs and outputs: `ClassificationResult`, `PriorityScoreResult`, `ExtractedDeadline`, `ExtractedTask`, `ExtractedEntity`, `SentimentAnalysisResult`, `SpamDetectionResult`, `SummaryResult`, and unified `AnalysisOutput`.
- **Category Classifier (`lib/models/classifier.ts`):**
  - Multi-class heuristic classification across 10 application categories (`Important`, `Deadlines`, `Jobs & Career`, `Education`, `Meetings`, `Promotions`, `Personal`, `Finance`, `Spam`, `General`).
  - Weighted keyword and phrase matching with word-boundary regexes, category weights, and normalized confidence computation.
  - Safe handling of empty, whitespace, and null inputs with default `General` baseline.
- **Deadline & Date Extractor (`lib/models/deadlines.ts`):**
  - Multi-pattern extraction: explicit month/day phrases ("November 15", "15 Nov 2026"), ISO 8601 calendar strings (`YYYY-MM-DD`), and relative dates ("tomorrow", "today", "by Friday", "next Monday").
  - Temporal anchoring against email reference date (`sentAt`).
  - Contextual confidence estimation based on deadline trigger phrases ("due by", "deadline is", "before").
- **Task & Action Item Extractor (`lib/models/tasks.ts`):**
  - Imperative action pattern recognizer ("please submit", "action required:", "can you please review", "make sure to", "don't forget to", "need you to").
  - Skips quoted reply chains (`> ...`).
  - Records exact evidence spans `{ text, start, end }`, confidence ratings, and deduplicates identical tasks per message.
- **Named Entity Extractor (`lib/models/entities.ts`):**
  - Extracts monetary amounts with currencies (`$`, `€`, `£`, `USD`, `EUR`, `GBP`), hyperlinked URLs (`http`, `https`), contact emails, international and domestic phone numbers, and organization entities.
  - Organization detection covers known enterprises and entities with corporate suffixes (`Inc`, `LLC`, `Corp`, `Technologies`, `Bank`, `University`).
  - Span overlap prevention ensures unambiguous entity boundaries.
- **Sentiment & Reply Detector (`lib/models/sentiment.ts`):**
  - Lexicon-based sentiment scoring with positive and negative term dictionaries, net polarity calculation (`positive`, `neutral`, `negative`).
  - Reply-needed detector flags explicit interrogatives (`?`), RSVP requests, and response-prompting phrases ("let me know", "please confirm", "what do you think").
- **Spam & Phishing Detector (`lib/models/spam.ts`):**
  - Security heuristic engine checking phishing phrases ("verify your account", "urgent wire transfer", "crypto investment", "account suspended"), suspicious TLDs, IP-based URLs, excessive ALL CAPS in subject lines, and sender domain mismatch indicators.
  - Produces calibrated `spamProbability` and descriptive risk reasons.
- **Summarizer (`lib/models/summarizer.ts`):**
  - Grounded extractive summarizer adhering to the 3-part structure: Overview + Key Facts (amounts, deadlines) + Action Required.
  - Generates bullet-point takeaways from extracted tasks and dates.
- **Pipeline Orchestrator (`lib/models/orchestrator.ts`):**
  - `analyzeEmailContent(input: EmailAnalysisInput): Promise<AnalysisOutput>`: Concurrently runs independent models using `Promise.all` (`runClassifier`, `runDeadlines`, `runTasks`, `runEntities`, `runSentiment`, `runSpam`).
  - Computes composite importance score and priority level using `runPriority`.
  - Generates grounded summary via `runSummarizer`.
  - Provides `analyzeEmailContentSync` synchronous fallback.
- **Integration with Workers & APIs:**
  - Integrated into `workers/analysis.ts` (`emailAnalyzeBatch`) and `app/api/analysis/[id]/route.ts`.
- **Tests Executed:** `tests/models.test.ts` (22 comprehensive unit and pipeline tests).
- **Cumulative Test Results:** 13 test files, 71/71 passing.
- **Build & Typecheck:** `npm run typecheck` clean (0 errors), `npm run build` production build succeeds cleanly with Turbopack.

---

## Phase 5 — AI Email Analysis Pipeline: FULLY VERIFIED

### Implemented Capabilities
- **Core Analysis Service (`lib/analysis/service.ts`):**
  - `runEmailAnalysis(userId, emailId)`: Orchestrates all Phase 4 NLP models (`classifier`, `priority`, `deadlines`, `tasks`, `entities`, `sentiment`, `spam`, `summarizer`).
  - Persists atomic updates to MongoDB `email_analysis` (`EmailAnalysisDoc`), including status tracking (`complete` | `failed` | `pending`), timestamps, category, importance scores, summary, and spam probability.
  - Idempotent task persistence into MongoDB `tasks` collection with compound dedupe keys (`task_${hash}`).
  - Idempotent deadline persistence into MongoDB `deadlines` collection with compound dedupe keys (`deadline_${hash}`).
  - Structured failure recording: records `status: "failed"` and error details in MongoDB if processing fails.
  - `getAnalysisDetail(userId, emailId)`: Returns email body, analysis doc, tasks, and deadlines with tenant isolation.
  - `getAnalysisStatusStats(userId)`: Computes user-level aggregates (total emails, analyzed count, pending count, failed count, category distribution, priority distribution, unread high-priority count).
- **Durable Inngest Background Jobs (`workers/analysis.ts` & `workers/system.ts`):**
  - `email/analyze.batch` (`emailAnalyzeBatch`): Concurrently processes batches of email IDs with user throttling, per-email error isolation, and automatically chains into semantic search embedding generation (`email/embed.batch`).
  - `email/analyze.single` (`emailAnalyzeSingle`): On-demand single-email analysis worker with automatic retries and single-item vector embedding trigger.
- **REST API Endpoints:**
  - `GET /api/analysis/[id]`: Retrieves persistent analysis intelligence, tasks, and deadlines for an email.
  - `POST /api/analysis/[id]`: Triggers on-demand re-analysis, updates persistent intelligence records, and returns updated payload.
  - `POST /api/analysis/batch`: Enqueues background batch analysis for an array of validated email IDs (`z.array().min(1).max(100)`), verifying user ownership before enqueuing Inngest events.
  - `GET /api/analysis/status`: Returns comprehensive intelligence dashboard metrics.
- **Synchronization Integration:**
  - Newly synced messages in `workers/email-sync.ts` (both initial sync and incremental sync) automatically enqueue `email/analyze.batch` for all newly ingested email IDs.
- **Tests Executed:** `tests/analysis-api.test.ts` (13 comprehensive tests covering GET, POST rerun, batch queueing, status analytics, tenant isolation, and error handling).
- **Cumulative Test Results:** 13 test files, 82/82 passing.
- **Build & Typecheck:** `npm run typecheck` clean (0 errors), `npm run build` succeeds cleanly with Turbopack.

---

## Phase 6 — Smart Unified Inbox: FULLY VERIFIED

### Implemented Capabilities
- **Shared Inbox Types & Utilities (`lib/inbox/types.ts`):**
  - Typed contracts `InboxEmailItem`, `AccountOption`, `InboxPagination`, `InboxSortOption`, and `escapeRegex()` for safe MongoDB text querying.
- **Enhanced Emails REST API (`app/api/emails/route.ts` & `app/api/emails/[id]/route.ts`):**
  - `GET /api/emails`: Added server-side text search (`q` across `subject`, `bodyText`, `from.name`, `from.address`), validated `category` & `priority` filtering, `unreadOnly` toggle, multi-mode sorting (`date_desc`, `date_asc`, `importance_desc`, `importance_asc`), and cursor/offset pagination (`limit`, `cursor`, `hasMore`, `nextCursor`). Enforces strict tenant isolation via `requireUser()` and `scoped(userId, ...)`.
  - `GET /api/emails/[id]`: Returns complete email body, AI analysis status/results, extracted tasks, and detected deadlines.
  - `PATCH /api/emails/[id]`: Zod-validated read/unread state updates (`isRead`) persisted to MongoDB with tenant isolation.
- **Smart Unified Inbox UI (`components/email/inbox-view.tsx`, `app/(app)/inbox/page.tsx`, `app/(app)/inbox/loading.tsx`):**
  - Server-side SSR hydration (`app/(app)/inbox/page.tsx`) respecting `category`, `accountId`, and `emailId` search parameters with initial pagination metadata and connected account sync statuses.
  - Real-time client querying against `/api/emails` on filter/search/sort changes (debounced search + `AbortController`), cursor pagination ("Load more messages"), loading skeletons, error alerts with retry, and tailored empty states (no connected accounts, empty inbox sync prompt, no matching filters).
  - Account sync status indicator with manual **Sync Now** (`POST /api/accounts/[id]/sync`) and **Refresh** controls.
  - Responsive split-pane layout displaying sender, date, unread indicator, AI summary preview, category badge, priority badge, importance score, reply-required indicator, spam risk warning, and attachments.
  - Automatic read-marking when opening unread messages with optimistic updates and rollback on failure.
- **Detailed Email View (`components/email/email-detail.tsx`, `components/email/email-detail-page-client.tsx`, `app/(app)/inbox/[id]/page.tsx`):**
  - Dedicated `/inbox/[id]` route and split-pane view showing full email headers (`From`, `To`, `Cc`, `sentAt`), AI Executive Summary, Category + confidence, Priority + Importance Score, Sentiment, Reply Required, Spam/Phishing security alert, Extracted Tasks, Detected Deadlines, Named Entities, failed/pending analysis states, Re-analyze action (`POST /api/analysis/[id]`), Mark Read/Unread toggle, and collapsible quoted thread history via `separateQuotedHistory()`.
  - Updated deep links in `components/search/search-view.tsx` and `components/chat/rag-assistant.tsx` to route directly to `/inbox/[id]`.
- **Tests Executed:**
  - `tests/emails-api.test.ts` (7 tests covering auth, pagination, search/filters, importance sorting, and `PATCH` read-state updates).
  - `tests/inbox-ui.test.ts` (5 tests covering account-missing empty state, zero-email sync prompt, AI badge/pagination rendering, full `EmailDetail` intelligence rendering, and spam/failed-analysis states).
- **Cumulative Test Results:** 14 test files, 90/90 passing.
- **Build & Typecheck:** `npm run typecheck` clean (0 errors), `npm run build` succeeds cleanly with Turbopack.

---

## Phase 7 — Semantic Search & RAG: FULLY VERIFIED

### Implemented Capabilities
- **Paragraph & Sentence-Aligned Chunker (`lib/rag/chunker.ts`):**
  - Splits long email bodies and oversized single paragraphs along paragraph/sentence boundaries (`<= 1000` chars per chunk) while preserving `Subject:` context.
- **384-d Semantic Embeddings (`lib/rag/embeddings.ts`):**
  - Deterministic L2-normalized 384-d vector projections using stop-word filtering, word unigrams, contextual bigrams, and subword 4-grams (`intern` ↔ `internship`), aligned with MongoDB Atlas `email_chunks_vector` (cosine similarity).
- **Idempotent Indexing & Backfill (`lib/rag/indexer.ts` & `workers/embeddings.ts`):**
  - `indexEmailsForUser()`: Upserts chunks atomically on `(emailId, chunkIndex)` scoped to `userId` and prunes stale higher-index chunks (`$gte: textChunks.length`).
  - `backfillMissingEmbeddings()`: Indexes recent unembedded emails for the user on demand.
  - Durable Inngest job `emailEmbedBatch` (`email/embed.batch`) with concurrency limits and retries.
- **Tenant-Scoped Vector Retrieval (`lib/rag/retrieval.ts`):**
  - Executes native MongoDB Atlas `$vectorSearch` pre-filtered by `userId` (plus optional `accountId` and `category`), with automatic exact cosine-similarity fallback when Atlas Vector Search is unavailable.
  - Deduplicates retrieved chunks by `emailId` (retaining highest relevance score) and enriches with parent email metadata strictly scoped by `userId`.
- **Grounded RAG Answer Generator (`lib/rag/generator.ts`):**
  - Supports natural-language queries across interviews, internships/careers, deadlines/assignments, meetings/schedules, finance/invoices, and general email search.
  - Synthesizes concise answers grounded strictly in retrieved email evidence with numbered `[1]`, `[2]` source references, deduplicated clickable `Citation` objects, insufficient-evidence handling, and prompt-injection filtering.
- **Search & RAG APIs (`app/api/search/route.ts`, `app/api/search/reindex/route.ts`, `app/api/chat/route.ts`, `app/api/chat/history/route.ts`):**
  - `POST /api/search`: Zod-validated natural-language semantic vector search with category/account filtering and strict tenant isolation.
  - `GET / POST /api/search/reindex`: Reports index coverage and backfills missing embeddings.
  - `POST /api/chat`: Validates user ownership of `conversationId`, retrieves authorized semantic chunks, generates grounded answer with citations, and persists conversation history in MongoDB `conversations`.
  - `GET /api/chat/history`: Returns latest user conversation with hydrated clickable citations scoped to `userId`.
- **Frontend Views (`components/search/search-view.tsx`, `components/chat/rag-assistant.tsx`):**
  - Connected Search UI with error states, index coverage bar, **Index Missing Emails** trigger, sample queries (`"When is my interview?"`, `"Find internship emails"`), relevance badges, and `/inbox/[id]` deep links.
  - Connected RAG Assistant with automatic conversation history loading, **New Chat** action, suggested question chips, and numbered clickable citations linking to `/inbox/[id]`.
- **Tests Executed:**
  - `tests/rag.test.ts` (6 tests: 384-d L2 normalization, interview & internship cosine similarity, oversized paragraph chunking, grounded answers + citation deduplication, prompt-injection defense).
  - `tests/rag-api.test.ts` (7 tests: idempotent indexing + stale chunk pruning, Atlas fallback + `userId` tenant isolation, `/api/search` auth/validation/results, `/api/chat` conversation ownership + citation persistence, `/api/chat/history` citation hydration, `/api/search/reindex`, and SSR UI rendering).
- **Cumulative Test Results:** 15 test files, 98/98 passing.
- **Build & Typecheck:** `npm run typecheck` clean (0 errors), `npm run build` succeeds cleanly with Turbopack.

---

## Phase 8 — Tasks, Deadlines & Notifications: FULLY VERIFIED

### Implemented Capabilities
- **Data Models & Indexes (`types/models.ts`, `lib/db/collections.ts`, `lib/db/indexes.ts`):**
  - Added optional `priority` (`High` | `Medium` | `Low`) to `TaskDoc`.
  - Added `NotificationDoc` and `notifications` collection with unique compound index `{ userId: 1, dedupeKey: 1 }` (`user_dedupe_unique`) and `{ userId: 1, read: 1, createdAt: -1 }` (`user_read_created`).
- **Timezone & Scheduling Utilities (`lib/utils/timezone.ts`):**
  - `isValidTimezone()`, `normalizeTimezone()`, `formatDateInTimezone()`, and `isItemOverdue()` handle IANA timezones accurately with `UTC` fallback and status-aware overdue evaluation.
- **Deduplicated Reminder & Notification Engine (`lib/notifications/service.ts`):**
  - `dispatchDueReminders()` checks confirmed deadlines (`reminderEnabled: true`) and pending tasks due within 24 hours or overdue.
  - Atomically upserts persistent `NotificationDoc` entries using `$setOnInsert` on `dedupeKey` so repeated hourly cron executions or retries never create duplicate notifications.
- **Durable Inngest Workers (`workers/reminders.ts` & `workers/system.ts`):**
  - `scheduledReminderCheck` (`cron: "0 * * * *"`, 2 retries) runs hourly across all users.
  - `userReminderCheck` (`notifications/reminders.check`) evaluates per-user reminders on demand.
- **REST API Endpoints:**
  - `GET / POST /api/tasks` & `PATCH / DELETE /api/tasks/[id]`: Supports priority, timezone, status (`suggested`, `pending`, `done`, `dismissed`), overdue filtering, source email traceability, deterministic `dedupeKey` for email-linked tasks, and tenant scoping.
  - `GET /api/deadlines` & `PATCH /api/deadlines/[id]`: Returns timezone-formatted due dates, `isOverdue` flags, and updates confirmation, reminders, and timezones.
  - `GET / POST / PATCH /api/notifications` & `PATCH / DELETE /api/notifications/[id]`: Lists user notifications + unread counts, triggers on-demand reminder checks, marks individual/all notifications read, and deletes notifications scoped by `userId`.
- **Tasks, Deadlines & Notifications Dashboard (`app/(app)/tasks/page.tsx` & `components/tasks/task-manager.tsx`):**
  - KPI strip for **Pending Tasks**, **Overdue**, **Completed**, and **Unread Reminders**.
  - Task filter views (`All Active`, `Overdue`, `Pending`, `Completed`) + Priority filter (`High`, `Medium`, `Low`), manual task creation with auto-detected browser timezone & priority selector, inline task editing, AI suggestion confirmation/dismissal, and `/inbox/[id]` source email links.
  - Deadlines tab separated into Overdue and Upcoming sections with timezone formatting and reminder toggles.
  - Notifications tab with **Check Reminders Now**, **Mark All Read**, individual read/dismiss controls, and source email deep links.
- **Tests Executed:**
  - `tests/tasks-api.test.ts` (8 tests: auth, CRUD, priority & overdue filters, timezone normalization, deadline overdue/timezone formatting).
  - `tests/notifications-reminders.test.ts` (4 tests: timezone validation/formatting & overdue boundaries, `dispatchDueReminders` deduplication across deadlines & tasks, Notifications REST APIs, and `TaskManager` SSR rendering).
- **Cumulative Test Results:** 16 test files, 105/105 passing.
- **Build & Typecheck:** `npm run typecheck` clean (0 errors), `npm run build` succeeds cleanly with Turbopack.

---

## Phase 9 — Security & Privacy: FULLY VERIFIED

### Audit Findings & Remediations Implemented
1. **Unused Rate Limiting & Unbounded Store (`lib/security/rate-limit.ts`):**
   - Added bounded key pruning (`MAX_STORE_KEYS`), `rateLimitKey()` (user ID or IP extraction), and `enforceRateLimit()` returning `AppError("RATE_LIMITED", 429)` with `Retry-After` headers.
   - Enforced per-user rate limits across costly/sensitive routes: `/api/search` (30/min), `/api/search/reindex` (5/min), `/api/chat` (20/min), `/api/analysis/[id]` (20/min), `/api/analysis/batch` (10/min), `/api/accounts/gmail/connect` (10/min), `/api/accounts/[id]/sync` (10/min), `/api/user/export` (5/min), and `DELETE /api/user/me` (5/min).
2. **CSRF Cross-Origin Protection & Error Header Hardening (`lib/api.ts`, `lib/errors.ts`):**
   - Added `verifySameOrigin()` inside `apiHandler()` to block cross-origin `POST`/`PUT`/`PATCH`/`DELETE` requests (`403 FORBIDDEN`) when browser `Origin` mismatches request host.
   - Added `x-content-type-options: nosniff` and `retry-after` headers on error responses.
3. **Security Headers & CSP (`next.config.ts`):**
   - Added `Content-Security-Policy` (restricting `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self' https://accounts.google.com`), `Cross-Origin-Opener-Policy: same-origin`, and `X-DNS-Prefetch-Control: off`.
4. **Log Redaction & Secret Scrubbing (`lib/logger.ts`):**
   - Expanded `REDACT` key list to cover `summary`, `prompt`, `excerpt`, `encrypted`, `verifier` alongside tokens, passwords, and email bodies.
   - Added `redactString()` to scrub inline `mongodb+srv://user:pass@`, `Bearer ...`, `access_token=...`, and `GOCSPX-...` secrets inside error messages and logs.
5. **Credential Hygiene & OAuth Error Sanitization (`lib/providers/credentials.ts`, `app/api/accounts/gmail/callback/route.ts`):**
   - `revokeAndDisconnectAccount()` now clears `encryptedCredentials: ""` in MongoDB upon disconnect.
   - `getFreshAccessToken()` scopes account updates by `userId`.
   - Gmail OAuth callback redirects sanitize unexpected non-`AppError` exceptions so internal messages never leak into query parameters.
6. **Audit Logging Integration (`lib/security/audit.ts` & API routes):**
   - Wired `logAuditEvent()` across OAuth initiation/connection, account disconnection, manual sync, batch analysis, search reindexing, data exports, and data purges.
7. **Account Data Export, Deletion & Privacy Controls (`lib/security/privacy.ts`, `app/api/user/export/route.ts`, `app/api/user/me/route.ts`, `app/api/user/audit/route.ts`, `components/settings/privacy-controls.tsx`, `app/(app)/settings/page.tsx`):**
   - `GET /api/user/export`: Exports user profile, connected accounts (omitting `encryptedCredentials`), emails, analysis, tasks, deadlines, notifications, conversations, and audit events with `Cache-Control: no-store`.
   - `DELETE /api/user/me`: Supports `scope=data` (revokes OAuth tokens and purges all synced/AI data) and `scope=account` (deletes all collections + user profile and clears Auth.js session cookies).
   - `GET /api/user/audit` & Settings UI: Interactive Privacy Controls card for JSON export, data purge, typed-confirmation account deletion, and recent security activity log.
- **Tests Executed:** `tests/security.test.ts` (7 tests covering CSRF, sliding-window rate limits + 429 on `/api/search`, log secret scrubbing, `encryptedCredentials` wipe on disconnect, credential-free data export, full data purge/account deletion, and `PrivacyControls` SSR rendering).
- **Cumulative Test Results:** 17 test files, 112/112 passing.
- **Build & Typecheck:** `npm run typecheck` clean (0 errors), `npm run build` succeeds cleanly with Turbopack.

---

## Phase 10 — Performance & Scalability: FULLY VERIFIED

### Optimizations Implemented
- **MongoDB Indexes & Lightweight Projections (`lib/db/indexes.ts`, `app/api/emails/route.ts`, `app/(app)/inbox/page.tsx`, `lib/analysis/service.ts`):**
  - Added compound indexes: `emails.user_read_sent` (`{ userId: 1, isRead: 1, sentAt: -1 }`), `analysis.user_importance` (`{ userId: 1, importanceScore: -1 }`), `chunks.user_category` (`{ userId: 1, category: 1 }`), `tasks.task_reminder_scan` (`{ status: 1, dueAt: 1 }`), and `deadlines.deadline_reminder_scan` (`{ status: 1, reminderEnabled: 1, dueAt: 1 }`).
  - Added targeted projections on `/api/emails`, `/inbox` SSR, and `getAnalysisStatusStats()` to skip large unused `entities`, `model`, `cc`, and `summary` fields in list/count queries.
- **LRU + TTL Caching Layer (`lib/cache/ttl-cache.ts`, `lib/rag/embeddings.ts`, `lib/analysis/service.ts`):**
  - Built bounded `TtlCache` with LRU eviction, TTL expiration, prefix invalidation, and hit/miss metrics.
  - Cached query embeddings (<= 600 chars, max 256 entries, 5m TTL) in `generateEmbedding()` and user analysis stats (15s TTL, invalidated automatically on `runEmailAnalysis()`) in `getAnalysisStatusStats()`.
- **Bounded Concurrency & Duplicate Skip (`lib/perf/concurrency.ts`, `workers/email-sync.ts`, `workers/analysis.ts`, `lib/rag/indexer.ts`):**
  - Built `mapWithConcurrency()` worker-pool helper with per-item failure isolation via `Promise.allSettled`-style results.
  - Upgraded `emailSyncInitial` and `emailSyncIncremental` to pre-filter existing `providerMessageId`s in MongoDB before calling Gmail API, fetching missing messages with bounded concurrency (5 workers).
  - Upgraded `emailAnalyzeBatch` to skip emails already completed on `model.version: "1.0.0"` (unless `force: true`) and process batches concurrently (4 workers).
  - Parallelized task/deadline upserts in `runEmailAnalysis()` and chunk upserts across concurrent emails in `indexEmailsForUser()`.
- **Performance Monitoring & Bottleneck Detection (`lib/perf/metrics.ts`, `lib/api.ts`, `app/api/health/route.ts`):**
  - Added `measureAsync()`, `recordTiming()`, and `getPerfSnapshot()` (rolling count, avg, p95, max, slowCount).
  - Instrumented `apiHandler()` to attach `x-response-time-ms` headers and emit `perf.slow_operation` warnings when handlers exceed 500ms.
  - Added `/api/health?metrics=1` to inspect non-sensitive rolling operation latencies.

### Measured Benchmarks (`tests/performance.test.ts`)
- **100 full NLP email analyses (`analyzeEmailContent`):** `32.43 ms` total (`0.32 ms/email`)
- **Embedding cache speedup:** `5` cold 384-d embeddings took `2.28 ms` (`0.456 ms` each) vs `250` warm cache hits in `0.35 ms` (`0.0014 ms` each)
- **500-vector 384-d cosine similarity scan + sort:** `1.6 ms`
- **Bounded concurrency (`mapWithConcurrency`):** 12 × 15ms tasks with concurrency limit `4` completed in `< 150 ms` while respecting `maxActive <= 4`
- **Cumulative Test Results:** 18 test files, 116/116 passing.
- **Build & Typecheck:** `npm run typecheck` clean (0 errors), `npm run build` succeeds cleanly with Turbopack.

---

---

## Phase 11 — Production Deployment & Launch: FULLY VERIFIED

### Completed Work

#### Vercel Deployment Configuration
- **`vercel.json`:** Serverless function config (`framework: "nextjs"`); `maxDuration: 60` for Inngest, re-index, and data-export routes; `maxDuration: 30` for OAuth callback and user-me routes.

#### OAuth Redirect URI — Dynamic Resolution
- **`lib/providers/gmail.ts`:** `redirectUri` now resolves at runtime from explicit constructor option → `GMAIL_REDIRECT_URI` → `AUTH_URL` → `https://${VERCEL_URL}` → `http://localhost:3000`. No more hardcoded localhost fallback.
- **`app/api/accounts/gmail/connect/route.ts`** and **`app/api/accounts/gmail/callback/route.ts`:** Pass `redirectUri` derived from `process.env.GMAIL_REDIRECT_URI || ${origin}/api/accounts/gmail/callback`.
- **`lib/env.ts`** and **`.env.example`:** Added optional `GMAIL_REDIRECT_URI`, `VERCEL_URL`, `INNGEST_DEV` to schema; documented production OAuth callback URIs and `AUTH_URL`.

#### Health Check Endpoint (`app/api/health/route.ts`)
- Upgraded readiness probe: `dbLatencyMs`, safe `envConfigured`/`envIssuesCount` (never exposes secrets), `?deep=1` checks `vectorIndexReady` on `email_chunks_vector`, `?metrics=1` returns `getPerfSnapshot()` rolling latency data, `Cache-Control: no-store`.

#### Error Boundaries
- **`app/global-error.tsx`:** Enhanced with `error.digest` reference ID, full recovery button, and styled layout.
- **`app/(app)/error.tsx`:** Recovery UI with retry + `/dashboard` link (Phase 11 Batch 1).

#### Database Backup & Restore (`lib/db/backup.ts`, `scripts/backup-db.ts`, `scripts/restore-db.ts`)
- EJSON-serialized backup with SHA-256 per-collection checksums.
- Dry-run mode (default) verifies checksums without touching live data.
- `--apply` mode upserts documents idempotently by `_id` then calls `ensureIndexes()`.
- Gitignored `backups/` directory.

#### Production Preflight (`scripts/verify-prod.ts`)
- `npm run preflight` validates env schema, MongoDB Atlas ping, all 11 collection standard/compound indexes, and Atlas Vector Search index; prints actionable `[WARN]` messages for Inngest keys and `AUTH_URL`.

#### Deployment Runbook (`docs/DEPLOYMENT_RUNBOOK.md`)
- Step-by-step Vercel, Google OAuth Console, MongoDB Atlas, Inngest Cloud, monitoring, and backup/restore instructions.

#### `package.json` Scripts Added
- `"db:backup"`, `"db:restore"`, `"preflight"`

---

### Verified Results (2026-11-27)

| Check | Result |
|---|---|
| `npm run typecheck` | ✅ 0 errors |
| `npm test` (19 test files) | ✅ **123/123 passing** |
| `npm run preflight` (live Atlas) | ✅ Env + DB + 11 indexes + vector index all PASS |
| `npm run db:backup` (live Atlas) | ✅ **602 docs** backed up across 11 collections with SHA-256 checksums |
| `npm run db:restore` dry-run (live Atlas) | ✅ **602/602 docs** checksum-verified; no writes applied |
| `npm run build` | ✅ Turbopack clean build — 36 routes compiled |
| `/api/health?deep=1&metrics=1` (prod server) | ✅ HTTP 200 — `status:"ok"`, `database:"up"`, `vectorIndexReady:true` |
| `/login` (prod server) | ✅ HTTP 200 |
| `/api/emails` unauthenticated (prod server) | ✅ HTTP 401 (auth guard working) |
| `/api/inngest` (prod server) | ✅ HTTP 200 (Inngest handler registered) |

**Preflight warnings (expected for local env — fix before `vercel --prod`):**
- `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` unset — required for Vercel + Inngest Cloud.
- `AUTH_URL` points to localhost — set `https://<your-domain>.vercel.app` in Vercel env vars.

---

### Modified Files (Phase 11)
- `vercel.json` — new
- `lib/providers/gmail.ts` — dynamic OAuth redirect URI
- `app/api/accounts/gmail/connect/route.ts` — pass runtime `redirectUri`
- `app/api/accounts/gmail/callback/route.ts` — pass runtime `redirectUri`
- `lib/env.ts` — optional `GMAIL_REDIRECT_URI`, `VERCEL_URL`, `INNGEST_DEV`
- `.env.example` — updated with production env guidance
- `app/api/health/route.ts` — upgraded readiness probe
- `app/global-error.tsx` — digest + recovery UI
- `app/(app)/error.tsx` — retry + dashboard link
- `lib/db/backup.ts` — new
- `scripts/backup-db.ts` — new
- `scripts/restore-db.ts` — new
- `scripts/verify-prod.ts` — new
- `docs/DEPLOYMENT_RUNBOOK.md` — new
- `package.json` — `db:backup`, `db:restore`, `preflight` scripts
- `.gitignore` — `backups/`
- `tests/deployment.test.ts` — new (7 tests)

---

### Remaining Manual Steps Before Go-Live
1. **`vercel login`** — authenticate the Vercel CLI.
2. **`vercel --prod`** — trigger production deployment.
3. Set Vercel env vars: `MONGODB_URI`, `AUTH_SECRET`, `AUTH_URL` (prod domain), `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `TOKEN_ENCRYPTION_KEY`, `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`, and optionally `GMAIL_REDIRECT_URI`.
4. Add `https://<your-domain>.vercel.app/api/accounts/gmail/callback` as an Authorised Redirect URI in Google OAuth Console.
5. Connect the Vercel project to Inngest Cloud and copy webhook signing key.
6. After deployment, hit `GET /api/health?deep=1` to confirm `status: "ok"` and `vectorIndexReady: true`.
7. Connect a Gmail account end-to-end via the production URL to verify full sync → analysis → RAG pipeline.

**All 11 phases are complete and verified. The application is production-ready pending the user's Vercel login and env-var configuration steps above.**

---

## Maintenance Update — Unified Inbox Text Overflow Fix (2026-12-05)

### Changes Implemented
- **`components/layout/app-shell.tsx`:** Added `min-w-0` to `<main>` so flex/grid descendants cannot expand the main column past the viewport width.
- **`components/email/inbox-view.tsx`:**
  - Added `min-w-0` to the root container, filter bar, search input container, controls group, split-view grid, left list column (`lg:col-span-5`), right detail column (`lg:col-span-7`), and list cards (`min-w-0 overflow-hidden`).
  - Added `max-w-full min-w-0` on `<select>` filter controls and sort wrapper, `max-w-full` on the category pills strip, `truncate` on single-account email label in the sync status bar, and `[overflow-wrap:anywhere]` on sync status text, error alert text, and email list snippet/summary previews.
- **`components/email/email-detail.tsx`:**
  - Added `min-w-0` and `[overflow-wrap:anywhere]` to the email header subject, `From`/`To`/`Cc` metadata block, spam warning text, AI analysis container, failed-analysis banner, AI executive summary, extracted task titles, detected deadlines, original message body, and quoted history blocks.
  - Replaced fixed `max-w-[240px]` on entity chips with `max-w-full min-w-0 truncate` and added `flex-wrap` on header/task action rows for narrow viewports.
- **`tests/inbox-ui.test.ts`:** Added regression test verifying `min-w-0`, `[overflow-wrap:anywhere]`, and `max-w-full` safeguards on `InboxView` and `EmailDetail` with long unbroken URLs, email addresses, subjects, tasks, and deadlines.

### Verified Results (2026-12-05)
| Check | Result |
|---|---|
| `npm run typecheck` | ✅ 0 errors |
| `npm test` (19 test files) | ✅ **124/124 passing** (`tests/inbox-ui.test.ts` 6/6) |
| `npm run build` | ✅ Turbopack clean build — 36 routes compiled |
| Headless Chrome viewport audit (`list.html` & `detail.html` with built CSS + long unbroken URL/email stress data) | ✅ `1440px`, `1280px`, `1024px` (desktop), `768px` (tablet), `375px` & `320px` (mobile): `docScrollW <= vw`, `overflowing=0` across all 12 checks |
