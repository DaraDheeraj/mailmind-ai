# MailMind AI

Serverless AI email management: Next.js (App Router) + TypeScript + Tailwind, MongoDB Atlas (+ Vector Search), Auth.js, Inngest, Vercel.

## Run locally (Windows 11, PowerShell)
```powershell
npm install
Copy-Item .env.example .env.local
# fill in .env.local (see comments inside)
npm run typecheck
npm test
npm run db:indexes     # creates MongoDB indexes (+ vector index on Atlas)
npm run dev            # http://localhost:3000
npm run inngest:dev    # in a second terminal
```
Health check: http://localhost:3000/api/health

See `DEVELOPMENT_PROGRESS.md` for status and `docs/` for design notes.
