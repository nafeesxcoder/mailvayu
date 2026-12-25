# MailVayu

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
  src/accounts/      Sending email IDs: connect, check, test email
  src/plans.ts       Plan prices and limits
  src/campaigns/     Drafts, launching, pausing, results, unsubscribe and tracking links
  src/sending/       The sending worker and how each email is built
  src/inbox/         Reading mail over IMAP, replies, leads, spam
  src/billing/       Razorpay subscriptions, trial and webhooks
  src/admin.ts       Platform admin: overview, workspaces, users, audit log
  src/team.ts        Invitations, roles, leaving and switching workspaces
  src/accounts/oauth.ts  Sign in with Google / Microsoft for email IDs
  src/mail.ts        Outgoing account emails
  scripts/           Local services, migrations, admin command
  tests/             End-to-end tests
  .env               Your local settings (never committed)
```

The frontend calls the backend's functions directly on the server, so the two run as one app and need no separate API address.

## Run it locally

Run every command from this folder.

1. `npm install`
2. Copy `backend/.env.example` to `backend/.env`, choose a password in `DATABASE_URL` and generate `CREDENTIALS_KEY` as the file explains.
3. `npm run services` and leave it running. It starts PostgreSQL, applies migrations, opens a test inbox at http://localhost:8025 and runs the sending worker.
4. In a second terminal: `npm run dev`, then open http://localhost:3000.

Account emails go to the test inbox only. Real mail servers are refused unless `ALLOW_REAL_EMAIL=true`. Connecting a real email ID still works: MailVayu only logs in to check it, and sends nothing until real email is switched on.

## Sending

Campaigns are sent by a background worker, never by the web app itself. Locally `npm run services` runs it; on a server run `npm run worker` as its own process next to `npm start`. It spaces emails from each email ID by `SEND_INTERVAL_SECONDS`, keeps each ID within its daily limit (days counted in `SEND_TIMEZONE`), retries temporary failures, treats refusals as bounces, and never sends one campaign twice to the same person.

## Inbox

For every email ID with IMAP set up, the worker reads INBOX and the spam folder every few minutes (the first read goes back 14 days). Replies are linked to the campaign email they answer, bounce reports put the address on the unsubscribe list, and replies sent from MailVayu stay in the same thread.

## Billing (Razorpay)

1. Create a Razorpay account and, under Subscriptions, four monthly plans: Starter ₹299 (100 email IDs), Growth ₹699 (300), Pro ₹1,199 (600) and Max ₹1,999 (1,000). No GST is added.
2. Put the API keys, the four plan ids and a webhook secret in `backend/.env` (see `.env.example`).
3. Add a webhook to `https://<your domain>/api/billing/webhook` with the `subscription.*` events and the same secret. Admin → Overview shows when the last webhook arrived, and warns when its secret doesn't match.

A payment switches the plan on as soon as Razorpay reports it to the browser, and the customer goes straight to the dashboard. When that report never comes (on phones Razorpay's window often closes while the customer approves the payment in their UPI app), MailVayu asks Razorpay itself: every few seconds while the checkout is open, when Billing opens, and before a new checkout starts. Trying again reuses the unpaid checkout, and a second subscription that gets paid for the same workspace is cancelled, so nobody pays twice. Renewals, failed payments and cancellations made in Razorpay still arrive by webhook.

New workspaces start without a plan. The ₹1 trial gives 10 email IDs at up to 50 emails a day each for 7 days, then Starter renews monthly. Admins can give any workspace a free plan, for family or partners, straight from Admin → Users (Give free); it is never billed. From the command line: `npm run admin -- plan <owner email> growth`.

Promo codes (Admin → Promo codes) take a percentage off a plan for a number of days. The customer types the code on Billing, pays the discounted price for those days when the plan starts, and then the normal monthly price. Razorpay doesn't let UPI AutoPay or e-mandate subscriptions change their price later, so the discount is paid up front instead of being taken off each month. Each workspace can use a code once; turning a code off doesn't change plans already started with it.

Admin → Settings lists who can open the owner console, and adds or removes admins by email.

Every email ID has a safe daily limit so it stays out of spam: Gmail 100, Outlook.com and Yahoo 80, business email (Google Workspace, Microsoft 365) 300, Zoho and other SMTP 200. A new email ID warms up over two weeks (40%, then 70%, then 100% of its limit).

## Team

Owners and admins invite people from **Team**. The invited person creates an account (or logs in) with the invited email and accepts the link. Owners can make members admins; admins can invite and remove members. Someone in several workspaces switches between them under their name in the sidebar.

## Sign in with Google / Microsoft

Email IDs can be connected with an App Password, or by signing in with Google or Microsoft when `GOOGLE_CLIENT_*` / `MICROSOFT_CLIENT_*` are set (see `.env.example`). The refresh token is stored encrypted. Google requires its app verification for the `https://mail.google.com/` scope before the general public can use it; until then only test users added in the Google Cloud console can sign in.

## Admin panel

Platform admins (`npm run admin -- grant you@example.com`) see **Admin** in the sidebar: revenue and sending health, every workspace with flags for high bounce or unsubscribe rates, pausing workspaces and campaigns, plans and trials, blocking users, and an audit log of every admin change.

## Going live with Docker

```
cp backend/.env.example backend/.env      # fill it in
echo POSTGRES_PASSWORD=<a long random password> > .env
docker compose up -d                      # database, migrations, web app, sending worker
```

Then put HTTPS in front of port 3000 and set `APP_URL` to that address.

## Going live without Docker

- Run `npm run build`, then `npm start` for the app and `npm run worker` for sending, each as its own process.
- Use a hosted PostgreSQL and set `DATABASE_URL`; run `npm run db:migrate` on each deploy.
- Set `APP_URL` to your https address, `ALLOW_REAL_EMAIL=true`, `RESEND_API_KEY` plus a `MAIL_FROM` on your Resend-verified domain (or real SMTP settings) for account emails, and new random `CREDENTIALS_KEY` and `TRACKING_SECRET` values.

## Changing the database

1. Edit `backend/src/db/schema.ts`.
2. `npm run db:generate` writes a new SQL file in `backend/migrations/`. Read it before using it.
3. `npm run db:migrate` applies it. `npm run services` also does this when it starts.

## Other commands

| Command | What it does |
| --- | --- |
| `npm run admin -- grant you@example.com` | Makes a confirmed user a platform admin (`revoke` undoes it) |
| `npm run admin -- plan you@example.com pro` | Puts that owner's workspace on a plan (`trial`, `starter`, `pro`, `business`) until billing exists |
| `npm run typecheck` | Checks types in both folders |
| `npm run build`, then `npm test` | Runs the end-to-end auth tests (needs `npm run services`) |
| `npm run brand` | Rebuilds the MailVayu logos, loader, favicons, app icons and sharing image from `frontend/scripts/build-brand.mjs` |
