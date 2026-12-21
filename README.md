# MailVanta

Premium email campaign management. Next.js, TypeScript, PostgreSQL, Drizzle ORM.

## Run it locally

1. `npm install`
2. Copy `.env.example` to `.env` and choose a password in `DATABASE_URL`.
3. `npm run services` and leave it running. It starts PostgreSQL, applies migrations and opens a test inbox at http://localhost:8025.
4. In a second terminal: `npm run dev`, then open http://localhost:3000.

Account emails go to the test inbox only. Real mail servers are refused unless `ALLOW_REAL_EMAIL=true`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run admin -- grant you@example.com` | Makes a confirmed user a platform admin (`revoke` undoes it) |
| `npm run db:generate` | Creates a migration after changing `lib/db/schema.ts` |
| `npm run db:migrate` | Applies migrations to `DATABASE_URL` |
| `npm run typecheck` | Checks types |
| `npm run build`, then `npm test` | Runs the end-to-end auth tests (needs `npm run services`) |
