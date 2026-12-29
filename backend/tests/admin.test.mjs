// End-to-end tests for the admin panel.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, test } from "node:test";
import { promisify } from "node:util";
import { PASSWORD, stack } from "./helpers.mjs";

const t = stack({ name: "mailvanta_test_admin", port: 3106, smtpPort: 1033, webPort: 8033 });
const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const clean = (res) => res.text.replace(/<!-- -->/g, "");
const done = (res) => decodeURIComponent(new URL(res.location ?? "/", t.BASE).searchParams.get("done") ?? "");
/** The message an action came back with, as shown on the page (it may contain %, so it isn't decoded twice). */
const said = (res) => new URL(res.location ?? "/", t.BASE).searchParams.get("done") ?? "";
const run = (...args) => promisify(execFile)(process.execPath, ["scripts/admin.mjs", ...args], { env: t.env });

async function user() {
  const u = await t.loggedIn();
  const [{ workspace_id: ws, id }] = await q("select m.workspace_id, u.id from members m join users u on u.id = m.user_id where u.email = $1", [u.email]);
  return { ...u, ws, id };
}
async function admin() {
  const u = await user();
  await run("grant", u.email);
  return u;
}

describe("admin panel", { concurrency: 1 }, () => {
  test("the owner logs in to the admin panel, which shows only admin sections", async () => {
    const a = await admin();
    const b = new t.Browser();
    assert.equal((await b.submit("/login", { email: a.email, password: PASSWORD })).location, "/admin");
    const again = await b.go("/login");
    assert.match(again.location ?? again.text, /^\/admin$|NEXT_REDIRECT;replace;\/admin;/, "logged-in owner skips the login page");
    const page = clean(await b.go("/admin"));
    for (const href of ["/admin/workspaces", "/admin/users", "/admin/promo-codes", "/admin/campaigns", "/admin/messages", "/admin/audit", "/admin/settings", "/admin/system"]) assert.match(page, new RegExp(`href="${href}"`));
    for (const href of ["/dashboard", "/inbox", "/campaigns", "/contacts", "/billing"]) assert.doesNotMatch(page, new RegExp(`href="${href}"`), `admin panel links to ${href}`);
    assert.doesNotMatch(page, /Start your 7-day trial/);
  });

  test("only platform admins can open any admin page", async () => {
    const u = await user();
    for (const path of ["/admin", "/admin/workspaces", "/admin/users", "/admin/campaigns", "/admin/audit", "/admin/system", `/admin/workspaces/${u.ws}`]) {
      assert.doesNotMatch(clean(await u.b.go(path)), /Everything happening|Every workspace on|Everyone with a|Live campaigns|Audit log|Pause all sending/, path);
    }
  });

  test("overview, search and workspace detail", async () => {
    const a = await admin();
    const other = await user();
    await q("update workspaces set name = 'Zebra Traders' where id = $1", [other.ws]);
    const o = clean(await a.b.go("/admin"));
    for (const m of [/Monthly revenue/, /Paying workspaces/, /Sent, last 24 hours/, /Bounce rate, 30 days/, /Sending worker/]) assert.match(o, m);
    const list = clean(await a.b.go("/admin/workspaces?q=zebra"));
    assert.match(list, /Zebra Traders/);
    assert.equal((list.match(/href="\/admin\/workspaces\/[0-9a-f-]{36}"/g) ?? []).length, 1);
    assert.match(clean(await a.b.go(`/admin/workspaces?q=${encodeURIComponent(other.email)}`)), /Zebra Traders/, "search by member email");
    const detail = clean(await a.b.go(`/admin/workspaces/${other.ws}`));
    assert.match(detail, new RegExp(other.email.replace(".", "\\.")));
    assert.match(detail, /Pause workspace/);
  });

  test("pause and resume a workspace, set its plan, with an audit trail", async () => {
    const a = await admin();
    const o = await user();
    const page = `/admin/workspaces/${o.ws}`;
    assert.match(done(await a.b.submit(page, { reason: "" }, { pick: 'name="reason"' })), /Write a reason/);
    assert.match(done(await a.b.submit(page, { reason: "Too many bounces" }, { pick: 'name="reason"' })), /Workspace paused/);
    assert.deepEqual(await q("select status, paused_reason from workspaces where id = $1", [o.ws]), [{ status: "paused", paused_reason: "Too many bounces" }]);
    assert.match(clean(await o.b.go("/dashboard")), /MailVayu has paused this workspace[\s\S]*Too many bounces/);
    assert.match(done(await a.b.submit(page, {}, { pick: ">Resume workspace<" })), /Workspace resumed/);

    assert.match(done(await a.b.submit(page, { plan: "max" }, { pick: 'name="plan"' })), /Max plan is now active for this workspace, free/);
    assert.deepEqual(await q("select plan, billing_status from workspaces where id = $1", [o.ws]), [{ plan: "max", billing_status: "manual" }]);
    assert.match(clean(await o.b.go("/billing")), /Max plan[\s\S]*Active[\s\S]*Your Max plan is active\. Connect up to 1,000 email IDs/);
    assert.doesNotMatch(clean(await o.b.go("/billing")), /free|given by/i);
    const log = clean(await a.b.go("/admin/audit"));
    for (const m of [/pause workspace/, /resume workspace/, /give free plan/, /Too many bounces/]) assert.match(log, m);
    assert.match(clean(await a.b.go(page)), /Admin history[\s\S]*give free plan/);

    // From the person's own page: give a free plan to their workspace, then take it away.
    const family = await user();
    const userPage = `/admin/users/${family.id}`;
    // Email IDs connected during the trial (capped at 50 a day) get their normal daily amount with the plan.
    await q(`insert into sending_accounts (workspace_id, from_name, email, provider, username, password_enc, smtp_host, smtp_port, smtp_security, daily_limit) values
      ($1, 'F', 'f1@family.test', 'gmail', 'x', 'v1:x:x:x', 'localhost', 1036, 'none', 50), ($1, 'F', 'f2@family.test', 'zoho', 'x', 'v1:x:x:x', 'localhost', 1036, 'none', 50),
      ($1, 'F', 'f3@family.test', 'gmail', 'x', 'v1:x:x:x', 'localhost', 1036, 'none', 30)`, [family.ws]);
    const limits = async () => (await q("select email, daily_limit from sending_accounts where workspace_id = $1 order by email", [family.ws])).map((r) => r.daily_limit);
    assert.match(clean(await a.b.go(userPage)), /Free plan[\s\S]*Give free plan/);
    assert.match(done(await a.b.submit(userPage, { plan: "growth" }, { pick: 'name="workspaceId"' })), /Growth plan is now active/);
    assert.deepEqual(await q("select plan, billing_status from workspaces where id = $1", [family.ws]), [{ plan: "growth", billing_status: "manual" }]);
    assert.deepEqual(await limits(), [100, 200, 30]);
    assert.match(clean(await family.b.go("/billing")), /Growth plan[\s\S]*Active[\s\S]*Your plan/);
    assert.match(clean(await a.b.go(userPage)), /Free Growth/);
    assert.match(done(await a.b.submit(userPage, {}, { pick: ">Remove free plan<" })), /Free plan removed/);
    assert.deepEqual(await q("select plan, billing_status from workspaces where id = $1", [family.ws]), [{ plan: "trial", billing_status: "none" }]);
    assert.deepEqual(await limits(), [50, 50, 30]);

    // Or straight from the users list.
    const list = `/admin/users?q=${encodeURIComponent(family.email)}`;
    assert.match(done(await a.b.submit(list, { plan: "pro" }, { pick: [`value="${family.ws}"`, ">Give free<"] })), /Pro plan is now active for this workspace/);
    assert.deepEqual(await q("select plan, billing_status from workspaces where id = $1", [family.ws]), [{ plan: "pro", billing_status: "manual" }]);
    assert.match(clean(await a.b.go(list)), /Remove free Pro/);
    assert.match(done(await a.b.submit(list, {}, { pick: [`value="${family.ws}"`, ">Remove free Pro<"] })), /Free plan removed/);
  });

  test("promo codes are made, changed, turned off and deleted in the owner console", async () => {
    const a = await admin();
    const page = "/admin/promo-codes";
    assert.match(clean(await a.b.go(page)), /No promo codes yet/);
    assert.match(said(await a.b.submit(page, { code: "diwali25", percentOff: "25", days: "10" })), /DIWALI25 is ready: 25% off for 10 days/);
    let list = clean(await a.b.go(page));
    assert.match(list, /DIWALI25[\s\S]*25% off for 10 days[\s\S]*Starter ₹75 · Growth ₹175 · Pro ₹300 · Max ₹500/);
    assert.match(said(await a.b.submit(page, { code: "DIWALI25", percentOff: "40", days: "10" })), /DIWALI25 is changed: 40% off for 10 days/);
    assert.match(said(await a.b.submit(page, {}, { pick: ['value="DIWALI25"', ">Turn off<"] })), /DIWALI25 is off/);
    list = clean(await a.b.go(page));
    assert.match(list, /40% off for 10 days[\s\S]*>Off</);
    assert.match(said(await a.b.submit(page, {}, { pick: ['value="DIWALI25"', ">Delete<"] })), /DIWALI25 is deleted/);
    assert.match(clean(await a.b.go("/admin/audit")), /make promo code[\s\S]*DIWALI25/);
  });

  test("block and unblock a user, and manage admins", async () => {
    const a = await admin();
    const o = await user();
    const back = `/admin/users?q=${encodeURIComponent(o.email)}`;
    assert.match(done(await a.b.submit(back, {}, { pick: [`value="${o.id}"`, ">Block<"] })), /is blocked and logged out everywhere/);
    assert.equal(await t.isLoggedIn(o.b), false, "their session ends");
    assert.match(clean(await new t.Browser().submit("/login", { email: o.email, password: PASSWORD })), /This account has been blocked/);
    assert.match(done(await a.b.submit(back, {}, { pick: [`value="${o.id}"`, ">Unblock<"] })), /can log in again/);
    const again = new t.Browser();
    assert.equal((await again.submit("/login", { email: o.email, password: PASSWORD })).location, "/dashboard");

    // Admins are made in Settings, not from the users list.
    assert.doesNotMatch(clean(await a.b.go(back)), />Make admin</);
    assert.match(done(await a.b.submit("/admin/settings", { email: "nobody@nowhere.test" })), /no MailVayu account for nobody@nowhere\.test/);
    assert.match(done(await a.b.submit("/admin/settings", { email: o.email.toUpperCase() })), /is now a platform admin/);
    assert.match(clean(await again.go("/admin")), /Everything happening/);
    assert.match(clean(await a.b.go("/admin/settings")), new RegExp(`${o.email.replace(/[.]/g, "\\.")}[\\s\\S]*Remove admin`));
    assert.match(done(await a.b.submit("/admin/settings", { email: o.email })), /already an admin/);
    // Admins can't lock themselves out.
    // The backend module connects to the database it is given when first loaded, so set that first.
    Object.assign(process.env, { DATABASE_URL: t.env.DATABASE_URL });
    const { setUserAdmin, setUserBlocked } = await import("../src/admin.ts");
    {
      const viewer = { id: a.id, email: a.email, isPlatformAdmin: true };
      assert.match((await setUserAdmin(viewer, a.id, false)).error, /can’t remove your own admin access/);
      assert.match((await setUserBlocked(viewer, a.id, true)).error, /can’t block yourself/);
      await globalThis.mailvantaPool?.end(); globalThis.mailvantaPool = undefined;
    }
  });

  test("the users list names each workspace, campaigns show what they sent, and deleting a workspace removes people who had only it", async () => {
    const a = await admin();
    const o = await user(), other = await user();
    assert.match(clean(await a.b.go(`/admin/users?q=${encodeURIComponent(o.email)}`)), /Test Person’s workspace/);
    const [c] = await q("insert into campaigns (workspace_id, name, subject, status) values ($1, 'Counted', 'Hi', 'completed') returning id", [o.ws]);
    await q(`insert into campaign_recipients (workspace_id, campaign_id, email, status, sent_at) values
      ($1, $2, 'r1@x.test', 'sent', now()), ($1, $2, 'r2@x.test', 'sent', now()), ($1, $2, 'r3@x.test', 'pending', null)`, [o.ws, c.id]);
    assert.match(clean(await a.b.go(`/admin/workspaces/${o.ws}`)), /Counted[\s\S]*?data-label="Sent">2</);
    // Someone else who also belongs to another workspace stays.
    await q("insert into members (workspace_id, user_id, role) values ($1, $2, 'member')", [o.ws, other.id]);
    const [{ name }] = await q("select name from workspaces where id = $1", [o.ws]);
    assert.match(done(await a.b.submit(`/admin/workspaces/${o.ws}`, { confirm: name }, { pick: 'name="confirm"' })), /was deleted/);
    assert.deepEqual(await q("select id from users where id = any($1::uuid[])", [[o.id, other.id]]), [{ id: other.id }], "its owner had no other workspace, so they're deleted too");
  });

  test("the System page shows how sending is going and changes how the platform runs, with an audit trail", async () => {
    const a = await admin();
    await q("delete from app_settings");
    await q("insert into heartbeats (name, at) values ('worker:box1:42', now()) on conflict (name) do update set at = now()");
    await q("insert into heartbeats (name, at) values ('worker:oldbox:7', now() - interval '10 minutes') on conflict (name) do update set at = excluded.at");
    let page = clean(await a.b.go("/admin/system"));
    assert.doesNotMatch(page, /oldbox:7|Stopped/, "a worker replaced by a deploy isn't listed");
    for (const text of ["Sent in the last hour", "Waiting to send", "box1:42", "Running", "Inbox reading", "Storage", "Pause all sending"]) assert.match(page, new RegExp(text), text);
    assert.match(page, /name="maxPaste"[^>]*value="100"/, "100 people per email until changed");

    // Settings: a bad value is refused and nothing changes; good values are saved and audited.
    const fields = { sendLanes: "8", sendGapSeconds: "30", maxPaste: "150", oncePerDay: "on", inboxEveryMinutes: "5", inboxLanes: "10", keepInboxDays: "90", keepEventsDays: "200" };
    assert.match(done(await a.b.submit("/admin/system", { ...fields, sendLanes: "500" }, { pick: 'name="maxPaste"' })), /Emails at once: at most 50/);
    assert.deepEqual(await q("select count(*)::int n from app_settings"), [{ n: 0 }]);
    assert.match(done(await a.b.submit("/admin/system", { ...fields, inboxPaused: "on" }, { pick: 'name="maxPaste"' })), /Settings saved/);
    const [{ value }] = await q("select value from app_settings where id = 'system'");
    assert.deepEqual(value, { sendingPaused: false, sendLanes: 8, sendGapSeconds: 30, maxPaste: 150, oncePerDay: true, inboxPaused: true, inboxEveryMinutes: 5, inboxLanes: 10, keepInboxDays: 90, keepEventsDays: 200 });
    assert.match((await q("select detail from audit_log where action = 'change system settings' order by created_at desc limit 1"))[0].detail, /maxPaste: 100 → 150/);

    // "One email a day per person" can be turned off for testing; the page then says so.
    assert.match(page, /name="oncePerDay" checked/, "on until changed");
    await a.b.submit("/admin/system", { ...fields, oncePerDay: null }, { pick: 'name="maxPaste"' });
    assert.equal((await q("select value->>'oncePerDay' v from app_settings"))[0].v, "false");
    assert.match(clean(await a.b.go("/admin/system")), /Testing mode: “One email a day per person” is off/);
    await a.b.submit("/admin/system", { ...fields, oncePerDay: "on" }, { pick: 'name="maxPaste"' });
    assert.equal((await q("select value->>'oncePerDay' v from app_settings"))[0].v, "true");
    assert.doesNotMatch(clean(await a.b.go("/admin/system")), /Testing mode/);

    // The big switch stops all sending, and saving other settings keeps it stopped.
    assert.match(done(await a.b.submit("/admin/system", {}, { pick: 'value="true"' })), /All sending is paused/);
    page = clean(await a.b.go("/admin/system"));
    assert.match(page, /Resume all sending/);
    await a.b.submit("/admin/system", fields, { pick: 'name="maxPaste"' });
    assert.equal((await q("select value->>'sendingPaused' p from app_settings"))[0].p, "true", "still paused after saving settings");
    assert.match(done(await a.b.submit("/admin/system", {}, { pick: [">Resume all sending<"] })), /Sending resumed/);
    assert.equal((await q("select value->>'sendingPaused' p from app_settings"))[0].p, "false");

    // Clean up deletes inbox mail past its keep time and keeps the rest.
    const [{ id: acc }] = await q(`insert into sending_accounts (workspace_id, email, from_name, provider, username, password_enc, smtp_host, smtp_port, smtp_security, daily_limit, status)
      values ($1, 'old@acme.test', 'A', 'custom', 'u', 'x', 'localhost', 25, 'none', 50, 'paused') returning id`, [a.ws]);
    for (const [uid, days] of [[1, 120], [2, 10]]) await q(`insert into inbox_messages (workspace_id, account_id, folder, uid, counterpart, sent_at) values ($1, $2, 'inbox', $3, 'x@y.test', now() - make_interval(days => $4))`, [a.ws, acc, uid, days]);
    assert.match(done(await a.b.submit("/admin/system", {}, { pick: ">Clean up now<" })), /Deleted 1 old inbox emails/);
    assert.deepEqual(await q("select uid from inbox_messages where account_id = $1", [acc]), [{ uid: 2 }]);
    assert.ok((await q("select 1 from audit_log where action = 'clean up'")).length);
    await q("delete from app_settings");
  });

  test("admin actions need admin access even when posted directly", async () => {
    const a = await admin();
    const victim = await user();
    const outsider = await user();
    // The outsider replays the admin's own pause form with their own login.
    const html = (await a.b.go(`/admin/workspaces/${victim.ws}`)).text;
    const form = html.match(/<form[\s\S]*?<\/form>/g).find((f) => f.includes('name="reason"'));
    const body = new FormData();
    for (const [tag] of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) body.append(tag.match(/name="([^"]*)"/)[1], (tag.match(/value="([^"]*)"/)?.[1] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    body.set("reason", "Hijack");
    await outsider.b.go(`/admin/workspaces/${victim.ws}`, { method: "POST", body, headers: { origin: t.BASE } });
    assert.deepEqual(await q("select status from workspaces where id = $1", [victim.ws]), [{ status: "active" }]);
  });
});
