# MailVanta

Premium email campaign management. Next.js, TypeScript, PostgreSQL, Drizzle ORM.

## Folders

```
frontend/            Next.js app: everything the browser sees
  app/               Pages
  components/        UI parts
  lib/auth/          Login cookie, page protection, form handlers
  public/brand/      Logo files
backend/             Database, rules and email. No Next.js code
  migrations/        SQL migrations, applied in order
  src/db/schema.ts   Database tables
  src/auth/          Accounts, passwords, sessions, rate limits
  src/contacts/      Contacts, lists, CSV import, unsubscribe list
  src/mail.ts        Outgoing account emails
  scripts/           Local services, migrations, admin command
  tests/             End-to-end tests
  .env               Your local settings (never committed)
```

The frontend calls the backend's functions directly on the server, so the two run as one app and need no separate API address.

## Run it locally

Run every command from this folder.

1. `npm install`
2. Copy `backend/.env.example` to `backend/.env` and choose a password in `DATABASE_URL`.
3. `npm run services` and leave it running. It starts PostgreSQL, applies migrations and opens a test inbox at http://localhost:8025.
4. In a second terminal: `npm run dev`, then open http://localhost:3000.

Account emails go to the test inbox only. Real mail servers are refused unless `ALLOW_REAL_EMAIL=true`.

## Changing the database

1. Edit `backend/src/db/schema.ts`.
2. `npm run db:generate` writes a new SQL file in `backend/migrations/`. Read it before using it.
3. `npm run db:migrate` applies it. `npm run services` also does this when it starts.

## Other commands

| Command | What it does |
| --- | --- |
| `npm run admin -- grant you@example.com` | Makes a confirmed user a platform admin (`revoke` undoes it) |
| `npm run typecheck` | Checks types in both folders |
| `npm run build`, then `npm test` | Runs the end-to-end auth tests (needs `npm run services`) |
| `npm run brand` | Regenerates the logo files |
