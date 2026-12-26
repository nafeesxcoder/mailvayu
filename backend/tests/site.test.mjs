// End-to-end tests for the public website pages, the contact form, and the admin tools for handling users.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, test } from "node:test";
import { promisify } from "node:util";
import { PASSWORD, stack } from "./helpers.mjs";

const t = stack({
  name: "mailvanta_test_site", port: 3110, smtpPort: 1036, webPort: 8036,
  env: { SITE_LEGAL_NAME: "Acme Digital Pvt Ltd", SITE_ADDRESS: "B-90, Sector 63, Noida 201301", SITE_SUPPORT_EMAIL: "help@acme.test", SITE_NOTIFY_EMAIL: "owner@acme.test" },
});
const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const clean = (res) => res.text.replace(/<!-- -->/g, "");
const done = (res) => decodeURIComponent(new URL(res.location ?? "/", t.BASE).searchParams.get("done") ?? "");
const run = (...args) => promisify(execFile)(process.execPath, ["scripts/admin.mjs", ...args], { env: t.env });

async function user(name) {
  const u = await t.loggedIn(name);
  const [{ workspace_id: ws, id }] = await q("select m.workspace_id, u.id from members m join users u on u.id = m.user_id where u.email = $1", [u.email]);
  return { ...u, ws, id };
}
async function admin() { const u = await user("Admin Person"); await run("grant", u.email); return u; }

describe("website and admin user tools", { concurrency: 1 }, () => {
  test("MailVayu logos and home screen icons are available before login", async () => {
    const home = clean(await new t.Browser().go("/"));
    assert.match(home, /<title>[^<]*MailVayu/);
    assert.match(home, /<img [^>]*alt="MailVayu"/);
    for (const asset of ["/favicon.ico", "/icon.svg", "/apple-icon.png", "/manifest.webmanifest"]) {
      assert.ok(home.includes(`href="${asset}`), asset);
      assert.equal((await fetch(t.BASE + asset)).status, 200, asset);
    }
    const manifest = await (await fetch(t.BASE + "/manifest.webmanifest")).json();
    assert.equal(manifest.name, "MailVayu");
    assert.deepEqual(new Set(manifest.icons.map((i) => i.sizes)), new Set(["192x192", "512x512"]));
    for (const icon of manifest.icons) {
      const image = await fetch(t.BASE + icon.src);
      assert.equal(image.status, 200, icon.src);
      const png = Buffer.from(await image.arrayBuffer());
      assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
    }
  });

  test("search engines get a sitemap, robots rules, canonical links and structured data", async () => {
    const b = new t.Browser();
    const robots = (await b.go("/robots.txt")).text;
    assert.match(robots, /Sitemap: https:\/\/mailvayu\.com\/sitemap\.xml/);
    for (const path of ["/admin", "/dashboard", "/inbox", "/api/"]) assert.ok(robots.includes(`Disallow: ${path}`), path);
    const sitemap = (await b.go("/sitemap.xml")).text;
    for (const path of ["", "/pricing", "/features", "/faq"]) assert.ok(sitemap.includes(`<loc>https://mailvayu.com${path}</loc>`), path);
    assert.ok(!sitemap.includes("/dashboard"));

    const home = clean(await b.go("/"));
    assert.match(home, /<link rel="canonical" href="https:\/\/mailvayu\.com"/);
    assert.match(home, /<meta name="description" content="[^"]*Gmail/);
    assert.match(home, /"@type":"SoftwareApplication"/);
    assert.match(home, /"@type":"Organization"/);
    assert.match(home, /<meta property="og:title"/);
    const pricing = clean(await b.go("/pricing"));
    assert.match(pricing, /<link rel="canonical" href="https:\/\/mailvayu\.com\/pricing"/);
    assert.match(pricing, /"priceCurrency":"INR"/);
    assert.match(clean(await b.go("/faq")), /"@type":"FAQPage"/);

    const u = await t.loggedIn("Seo Person");
    assert.match(clean(await u.b.go("/dashboard")), /<meta name="robots" content="noindex, nofollow"/);
  });

  test("public pages show real details", async () => {
    const b = new t.Browser();
    for (const [path, text] of [["/features", /Many email IDs, one campaign/], ["/faq", /How does the ₹1 trial work\?/], ["/about", /Acme Digital Pvt Ltd/], ["/contact", /help@acme\.test/], ["/terms", /Terms of service[\s\S]*Acme Digital Pvt Ltd/], ["/privacy", /Digital Personal Data Protection Act/], ["/refund", /Refund and cancellation policy/]]) {
      const res = await b.go(path);
      assert.equal(res.status, 200, path);
      assert.match(clean(res), text, path);
    }
    const home = clean(await b.go("/"));
    for (const link of ["/features", "/faq", "/contact", "/terms", "/privacy", "/refund"]) assert.match(home, new RegExp(`href="${link}"`));
  });

  test("contact form: checks, stores, notifies, ignores bots", async () => {
    const b = new t.Browser();
    const bad = clean(await b.submit("/contact", { name: "", email: "nope", message: "hi" }));
    for (const m of [/Enter your name/, /Enter a valid email address/, /at least 10 characters/]) assert.match(bad, m);
    const ok = clean(await b.submit("/contact", { name: "Ravi", email: "ravi@shop.test", company: "Ravi Shop", phone: "+91 98765 43210", topic: "sales", message: "Do you have a plan for 20 email IDs?" }));
    assert.match(ok, /Message sent/);
    assert.deepEqual(await q("select name, email, topic from contact_messages"), [{ name: "Ravi", email: "ravi@shop.test", topic: "sales" }]);
    const notice = await t.waitMail("owner@acme.test", "New message from Ravi");
    assert.match(notice.text, /Do you have a plan for 20 email IDs\?/);
    const bot = clean(await new t.Browser().submit("/contact", { name: "Bot", email: "bot@spam.test", message: "Buy cheap things now!!!", website: "http://spam.test" }));
    assert.match(bot, /Message sent/, "bots see success");
    assert.equal((await q("select count(*)::int n from contact_messages"))[0].n, 1, "but nothing is stored");
  });

  test("admin messages: list and mark handled", async () => {
    const a = await admin();
    assert.match(clean(await a.b.go("/admin")), /1 website message is waiting/);
    const page = clean(await a.b.go("/admin/messages"));
    assert.match(page, /Ravi[\s\S]*Plans and pricing[\s\S]*Do you have a plan/);
    assert.match(done(await a.b.submit("/admin/messages", {}, { pick: ">Mark handled<" })), /Marked handled/);
    assert.match(clean(await a.b.go("/admin/messages?show=handled")), new RegExp(`Handled by ${a.email.replace(".", "\\.")}`));
    const outsider = await user("Outsider");
    assert.doesNotMatch(clean(await outsider.b.go("/admin/messages")), /Ravi/);
  });

  test("a user's page: reset link, confirm email, log out, notes", async () => {
    const a = await admin();
    const o = await user("Olive");
    const page = `/admin/users/${o.id}`;
    const p = clean(await a.b.go(page));
    for (const m of [/Olive/, /Last login/, /Logged in now<\/dt><dd>Yes/, /Workspaces/]) assert.match(p, m);

    assert.match(done(await a.b.submit(page, {}, { pick: ">Email a password reset code<" })), /reset code was emailed/);
    const mail = await t.waitMail(o.email, t.RESET_MAIL);
    assert.match(mail.text, /MailVayu support sent you this code/);
    assert.match(done(await a.b.submit(page, {}, { pick: ">Log out everywhere<" })), /logged out on every device/);
    assert.equal(await t.isLoggedIn(o.b), false);
    assert.match(done(await a.b.submit(page, { note: "Called on 22 Dec, wants Business plan." }, { pick: 'name="note"' })), /Note saved/);
    assert.match(clean(await a.b.go(page)), /Called on 22 Dec, wants Business plan\./);
    for (const action of ["send password reset", "log out everywhere"]) assert.match(clean(await a.b.go(page)), new RegExp(action));

    // Someone who never got the confirmation email.
    const b = new t.Browser(), email = `stuck${Date.now()}@example.com`;
    await b.submit("/register", { name: "Stuck", email, password: PASSWORD });
    const [{ id }] = await q("select id from users where email = $1", [email]);
    assert.match(done(await a.b.submit(`/admin/users/${id}`, {}, { pick: ">Confirm their email<" })), /is confirmed/);
    assert.equal((await b.submit("/login", { email, password: PASSWORD })).location, "/dashboard");
  });

  test("users list: filters and CSV export", async () => {
    const a = await admin();
    const evil = await user("=HYPERLINK(\"http://x\")");
    await q("update users set disabled_at = now() where id = $1", [evil.id]);
    assert.match(clean(await a.b.go("/admin/users?f=blocked")), new RegExp(evil.email.replace(".", "\\.")));
    assert.doesNotMatch(clean(await a.b.go("/admin/users?f=blocked")), new RegExp(a.email.replace(".", "\\.")));
    const csv = await a.b.go(`/api/admin/users.csv?q=${encodeURIComponent(evil.email)}`);
    assert.match(csv.text, /^\uFEFF?Name,Email,Status/);
    assert.match(csv.text, /"'=HYPERLINK\(""http:\/\/x""\)"/, "formulas are neutralised for Excel");
    assert.match(csv.text, /Blocked/);
    const outsider = await user("Nosy");
    assert.equal((await outsider.b.go("/api/admin/users.csv")).status, 404);
  });

  test("ownership, email ID pause, deleting users and workspaces", async () => {
    const a = await admin();
    const owner = await user("Owner O");
    const mate = await user("Mate M");
    await q("insert into members (workspace_id, user_id, role) values ($1, $2, 'member')", [owner.ws, mate.id]);
    const wsPage = `/admin/workspaces/${owner.ws}`;

    // An owner of a shared workspace can't be deleted until it has a new owner.
    assert.match(done(await a.b.submit(`/admin/users/${owner.id}`, { confirm: owner.email }, { pick: 'name="confirm"' })), /Transfer ownership first/);
    assert.match(done(await a.b.submit(`/admin/users/${owner.id}`, { confirm: "wrong@x.test" }, { pick: 'name="confirm"' })), /to confirm/);
    assert.match(done(await a.b.submit(wsPage, { userId: mate.id }, { pick: 'name="userId"' })), /now owns the workspace/);
    const roles = Object.fromEntries((await q("select u.email, m.role from members m join users u on u.id = m.user_id where m.workspace_id = $1", [owner.ws])).map((r) => [r.email, r.role]));
    assert.deepEqual(roles, { [owner.email]: "admin", [mate.email]: "owner" });
    assert.match(done(await a.b.submit(`/admin/users/${owner.id}`, { confirm: owner.email }, { pick: 'name="confirm"' })), /was deleted/);
    assert.equal((await q("select count(*)::int n from users where id = $1", [owner.id]))[0].n, 0);
    assert.equal((await q("select count(*)::int n from workspaces where id = $1", [owner.ws]))[0].n, 1, "the shared workspace stays");

    // Pause one email ID.
    await q("insert into sending_accounts (workspace_id, from_name, email, provider, username, password_enc, smtp_host, smtp_port, smtp_security, daily_limit) values ($1, 'M', 'spammy@acme.test', 'custom', 'x', 'v1:x:x:x', 'localhost', 1036, 'none', 50)", [owner.ws]);
    assert.match(done(await a.b.submit(wsPage, {}, { pick: [">Pause<", 'name="accountId"'] })), /is paused and won’t send/);
    assert.deepEqual(await q("select status from sending_accounts where email = 'spammy@acme.test'"), [{ status: "paused" }]);

    // Delete the workspace: its name must be typed; its only member goes with it.
    assert.match(done(await a.b.submit(wsPage, { confirm: "nope" }, { pick: [">Delete for good<", 'name="confirm"'] })), /Type the workspace name/);
    const [{ name }] = await q("select name from workspaces where id = $1", [owner.ws]);
    assert.match(done(await a.b.submit(wsPage, { confirm: name }, { pick: [">Delete for good<", 'name="confirm"'] })), /was deleted/);
    assert.equal((await q("select count(*)::int n from workspaces where id = $1", [owner.ws]))[0].n, 0);
    assert.equal((await q("select count(*)::int n from users where id = $1", [mate.id]))[0].n, 1, "Mate still has their own workspace");
    assert.match(clean(await a.b.go("/admin/audit")), /transfer ownership[\s\S]*|delete workspace/);
  });
});
