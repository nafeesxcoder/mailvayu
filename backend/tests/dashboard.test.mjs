import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { stack } from "./helpers.mjs";

const zone = "Asia/Kolkata";
const t = stack({ name: "mailvanta_test_dashboard", port: 3121, smtpPort: 1051, webPort: 8051, env: { SEND_TIMEZONE: zone } });
const q = async (sql, args) => (await t.db.query(sql, args)).rows;

before(() => {
  Object.assign(process.env, { DATABASE_URL: t.env.DATABASE_URL, SEND_TIMEZONE: zone });
});
after(async () => { await globalThis.mailvantaPool?.end(); });

async function workspace() {
  const user = await t.loggedIn();
  const [member] = await q("select workspace_id from members join users on users.id = members.user_id where email = $1", [user.email]);
  return { ws: member.workspace_id, browser: user.b };
}

test("dashboard uses local send dates, includes empty days and skips older sends", async () => {
  const { dashboard } = await import("../src/reports.ts");
  const { ws, browser } = await workspace();
  const [c] = await q("insert into campaigns (workspace_id, name, status) values ($1, 'Winter', 'completed') returning id", [ws]);
  await q(`insert into campaign_recipients (workspace_id, campaign_id, email, status, sent_at, opened_at, replied_at)
    select $1, $2, n || '@example.test', 'sent',
      ((now() at time zone $3)::date - n)::timestamp at time zone $3,
      case when n = 6 then now() end, case when n = 7 then now() end
    from unnest(array[0, 6, 7, 29, 30]) n`, [ws, c.id, zone]);

  const { days } = await dashboard(ws);
  assert.equal(days.length, 30);
  assert.equal(days[0].sent, 1);
  assert.equal(days.at(-2).sent, 0);
  assert.equal(days.at(-7).opened, 1);
  assert.equal(days.at(-8).replied, 1);
  assert.equal(days.slice(-7).reduce((n, d) => n + d.sent, 0), 2);
  assert.equal(days.reduce((n, d) => n + d.sent, 0), 4);
  assert.match((await browser.go("/dashboard")).text, /Emails sent<\/dt><dd>4</);
});

test("setup requires a deliverable list and daily usage respects a new account's warmup", async () => {
  const { dashboard } = await import("../src/reports.ts");
  const { accountsWithUsage } = await import("../src/accounts/index.ts");
  const { ws, browser } = await workspace();
  assert.match((await browser.go("/dashboard")).text, /Before you send/);
  const [a] = await q(`insert into sending_accounts
    (workspace_id, from_name, email, provider, username, password_enc, smtp_host, smtp_port, smtp_security, daily_limit, warmup_started_at)
    values ($1,'Test','sender@example.test','custom','sender','unused','localhost',1051,'none',50,now()) returning id`, [ws]);
  await q(`insert into account_daily (account_id, day, sent) values
    ($1, (now() at time zone $2)::date, 8), ($1, (now() at time zone $2)::date - 1, 17)`, [a.id, zone]);
  const [account] = await accountsWithUsage(ws);
  assert.deepEqual([account.used, account.todayLimit], [8, 20]);

  await q("update workspaces set postal_address = 'Example Road' where id = $1", [ws]);
  await q(`with l as (insert into lists (workspace_id, name) values ($1, 'Updates') returning id),
    c as (insert into contacts (workspace_id, email, consent_source) values ($1, 'reader@example.test', 'Signup') returning id)
    insert into list_members (workspace_id, list_id, contact_id) select $1, l.id, c.id from l, c`, [ws]);
  assert.equal((await dashboard(ws)).audience, true);
  const page = (await browser.go("/dashboard")).text;
  assert.doesNotMatch(page, /Before you send/);
  assert.match(page, /<progress [^>]*value="8" max="20"/);
  await q("insert into suppressions (workspace_id, email, reason) values ($1, 'reader@example.test', 'manual')", [ws]);
  assert.equal((await dashboard(ws)).audience, false);
});

test("campaign search, status links and pagination stay inside the workspace", async () => {
  const { ws, browser } = await workspace();
  const other = await workspace();
  await q(`insert into campaigns (workspace_id, name, subject, status) values
    ($1, 'Special offer', 'Save 15% today', 'scheduled'),
    ($1, 'Draft offer', 'Save 15% today', 'draft'),
    ($2, 'Private offer', 'Save 15% today', 'scheduled')`, [ws, other.ws]);
  await q(`insert into campaigns (workspace_id, name, created_at)
    select $1, 'Series ' || n, now() - n * interval '1 hour' from generate_series(1, 26) n`, [ws]);
  assert.match((await browser.go("/dashboard")).text, /href="\/campaigns\?status=scheduled"/);
  const results = (await browser.go("/campaigns?q=SAVE%2015%25&status=scheduled")).text;
  assert.match(results, /Special offer/);
  assert.doesNotMatch(results, /Draft offer|Private offer/);
  const page = (await browser.go("/campaigns?q=series&status=draft&page=2")).text;
  assert.match(page, /Series 26/);
  assert.doesNotMatch(page, /Series 25/);
});

test("the dashboard lists drafts saved to finish later, not campaigns already sent", async () => {
  const { ws, browser } = await workspace();
  await q(`insert into campaigns (workspace_id, name, subject, status) values
    ($1, 'Half-written pitch', 'Hello', 'draft'), ($1, 'Already went out', 'Hello', 'completed')`, [ws]);
  const page = (await browser.go("/dashboard")).text.replace(/<!-- -->/g, "");
  assert.match(page, /<h2>Drafts<\/h2>[\s\S]*Half-written pitch/);
  assert.doesNotMatch(page, /Already went out/);
  assert.match(page, /href="\/campaigns\?status=draft"/);
});

test("Send emails lists drafts and emails still going out, not ones already sent", async () => {
  const { ws, browser } = await workspace();
  await q(`insert into campaigns (workspace_id, name, subject, status) values
    ($1, 'Unfinished pitch', 'Hi', 'draft'), ($1, 'Goes out Monday', 'Hi', 'scheduled'),
    ($1, 'Done and dusted', 'Hi', 'completed'), ($1, 'Stopped early', 'Hi', 'cancelled')`, [ws]);
  const page = (await browser.go("/campaigns")).text.replace(/<!-- -->/g, "");
  assert.match(page, /<h1>Send emails<\/h1>/);
  assert.match(page, /Sending and scheduled[\s\S]*Goes out Monday[\s\S]*<h2>Drafts<\/h2>[\s\S]*Unfinished pitch/);
  assert.doesNotMatch(page, /Done and dusted|Stopped early/, "emails already sent don't show");
  assert.match(page, />Write new email</);
  // The sidebar says what each page does.
  for (const name of ["Send emails", "Inbox", "Email IDs", "Plan &amp; billing", "Settings"]) assert.match(page, new RegExp(`<span class="nav-label">${name}</span>`));
});
