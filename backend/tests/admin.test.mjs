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
    for (const href of ["/admin/workspaces", "/admin/users", "/admin/campaigns", "/admin/messages", "/admin/audit"]) assert.match(page, new RegExp(`href="${href}"`));
    for (const href of ["/dashboard", "/inbox", "/campaigns", "/contacts", "/billing"]) assert.doesNotMatch(page, new RegExp(`href="${href}"`), `admin panel links to ${href}`);
    assert.doesNotMatch(page, /Start your 7-day trial/);
  });

  test("only platform admins can open any admin page", async () => {
    const u = await user();
    for (const path of ["/admin", "/admin/workspaces", "/admin/users", "/admin/campaigns", "/admin/audit", `/admin/workspaces/${u.ws}`]) {
      assert.doesNotMatch(clean(await u.b.go(path)), /Everything happening|Every workspace on|Everyone with a|Live campaigns|Audit log/, path);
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

    assert.match(done(await a.b.submit(page, { plan: "max" }, { pick: 'name="plan"' })), /Max is now free for this workspace/);
    assert.deepEqual(await q("select plan, billing_status from workspaces where id = $1", [o.ws]), [{ plan: "max", billing_status: "manual" }]);
    assert.match(clean(await o.b.go("/billing")), /Your Max plan is free, given by MailVayu/);
    const log = clean(await a.b.go("/admin/audit"));
    for (const m of [/pause workspace/, /resume workspace/, /give free plan/, /Too many bounces/]) assert.match(log, m);
    assert.match(clean(await a.b.go(page)), /Admin history[\s\S]*give free plan/);

    // From the person's own page: give a free plan to their workspace, then take it away.
    const family = await user();
    const userPage = `/admin/users/${family.id}`;
    assert.match(clean(await a.b.go(userPage)), /Free plan[\s\S]*Give free plan/);
    assert.match(done(await a.b.submit(userPage, { plan: "growth" }, { pick: 'name="workspaceId"' })), /Growth is now free/);
    assert.deepEqual(await q("select plan, billing_status from workspaces where id = $1", [family.ws]), [{ plan: "growth", billing_status: "manual" }]);
    assert.match(clean(await a.b.go(userPage)), /Free Growth/);
    assert.match(done(await a.b.submit(userPage, {}, { pick: ">Remove free plan<" })), /Free plan removed/);
    assert.deepEqual(await q("select plan, billing_status from workspaces where id = $1", [family.ws]), [{ plan: "trial", billing_status: "none" }]);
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

    assert.match(done(await a.b.submit(back, {}, { pick: [`value="${o.id}"`, ">Make admin<"] })), /is now a platform admin/);
    assert.match(clean(await again.go("/admin")), /Everything happening/);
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
