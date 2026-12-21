// End-to-end auth tests against the production build. Needs "npm run services" running and "npm run build" done.
// Uses its own database (mailvanta_test) and its own inbox, so development data is never touched.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import pg from "pg";
import { startInbox } from "../scripts/inbox.mjs";
import { runMigrations } from "../scripts/migrate.mjs";

const PORT = 3100, BASE = `http://localhost:${PORT}`, COOKIE = "__Host-mailvanta_session", PASSWORD = "correct horse 1";
const url = new URL(process.env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(url.hostname), "Tests only run against a local database");
const adminUrl = Object.assign(new URL(url), { pathname: "/postgres" }).href;
const testUrl = Object.assign(new URL(url), { pathname: "/mailvanta_test" }).href;
const env = { ...process.env, DATABASE_URL: testUrl, APP_URL: BASE, SMTP_HOST: "localhost", SMTP_PORT: "1026", ALLOW_REAL_EMAIL: "false" };

let inbox, server, db, log = "", n = 0;

before(async () => {
  const root = new pg.Client({ connectionString: adminUrl });
  await root.connect();
  await root.query("drop database if exists mailvanta_test with (force)");
  await root.query("create database mailvanta_test");
  await root.end();
  await runMigrations(testUrl);
  db = new pg.Pool({ connectionString: testUrl });
  db.on("error", () => {});
  inbox = await startInbox({ smtpPort: 1026, webPort: 8026 });
  server = spawn(process.execPath, ["scripts/next.mjs", "start", "-p", String(PORT)], { env, cwd: "../frontend" });
  for (const s of [server.stdout, server.stderr]) s.on("data", (d) => (log += d));
  await until(() => fetch(BASE + "/login").then((r) => r.ok, () => false), "server start");
});
after(async () => { server?.kill(); await db?.end(); await inbox?.stop(); });

async function until(check, what) {
  for (let i = 0; i < 100; i++) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out: ${what}\n${log}`);
}

/** A browser without JavaScript: keeps cookies, follows nothing, submits the real forms. */
class Browser {
  jar = new Map();
  ip = `10.0.${++n >> 8}.${n & 255}`;
  async go(path, init = {}) {
    const res = await fetch(BASE + path, { redirect: "manual", ...init, headers: { cookie: [...this.jar].map((c) => c.join("=")).join("; "), "x-forwarded-for": this.ip, ...init.headers } });
    this.setCookie = res.headers.getSetCookie();
    for (const c of this.setCookie) { const [k, v] = c.split(";")[0].split(/=(.*)/s); if (v) this.jar.set(k, v); else this.jar.delete(k); }
    const text = await res.text();
    return { status: res.status, location: res.headers.get("location"), text };
  }
  async submit(path, fields, headers = {}) {
    const { text } = await this.go(path);
    const html = text.match(/<form[\s\S]*?<\/form>/)?.[0];
    assert.ok(html, `No form on ${path}`);
    const form = new FormData();
    const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
    for (const [tag] of html.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) form.set(decode(tag.match(/name="([^"]*)"/)[1]), decode(tag.match(/value="([^"]*)"/)?.[1] ?? ""));
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    return this.go(path, { method: "POST", body: form, headers: { origin: BASE, ...headers } });
  }
}

const newEmail = () => `user${++n}@example.com`;
const mailTo = (to, subject) => inbox.messages.filter((m) => m.to === to && (!subject || m.subject === subject));
const link = (m) => { const u = new URL(m.text.match(/http\S+/)[0]); return u.pathname + u.search; };
const waitMail = (to, subject, count = 1) => until(() => mailTo(to, subject).length >= count && mailTo(to, subject)[0], `mail "${subject}" to ${to}`);

async function registered() {
  const email = newEmail(), b = new Browser();
  const res = await b.submit("/register", { name: "Test Person", email, password: PASSWORD });
  assert.match(res.text, /Check your inbox/);
  return { email, b, verifyLink: link(await waitMail(email, "Confirm your email address")) };
}
async function verified() {
  const u = await registered();
  assert.match((await u.b.submit(u.verifyLink, {})).text, /Email confirmed/);
  return u;
}
async function loggedIn() {
  const u = await verified();
  const res = await u.b.submit("/login", { email: u.email, password: PASSWORD });
  assert.equal(res.location, "/dashboard");
  return u;
}
const isLoggedIn = async (b) => { const r = await b.go("/dashboard"); return r.status === 200 && r.text.includes("Emails sent"); };

describe("auth", { concurrency: 4 }, () => {
  test("app pages need a login", async () => {
    for (const path of ["/dashboard", "/campaigns", "/campaigns/new", "/accounts", "/admin"]) {
      const res = await new Browser().go(path);
      assert.equal(res.status, 307, path);
      assert.equal(new URL(res.location, BASE).pathname, "/login", path);
      const forged = new Browser();
      forged.jar.set(COOKIE, "made-up-token");
      const page = await forged.go(path);
      assert.doesNotMatch(page.text, /Emails sent|Campaign name|hello@example\.com|<table/, `${path} leaked with a forged cookie`);
    }
  });

  test("register checks its input on the server", async () => {
    const res = await new Browser().submit("/register", { name: " ", email: "nope", password: "short" });
    for (const m of [/Enter your name/, /Enter a valid email address/, /Use at least 8 characters/]) assert.match(res.text, m);
    assert.match(res.text, /value="nope"/, "typed email is kept");
  });

  test("register, confirm, log in, log out", async () => {
    const { email, b, verifyLink } = await registered();
    assert.match((await b.submit("/login", { email, password: PASSWORD })).text, /Confirm your email address first/);
    assert.equal(b.jar.size, 0, "no session before the email is confirmed");
    const fresh = link(await waitMail(email, "Confirm your email address", 2));
    assert.match((await b.submit(verifyLink, {})).text, /already used or has expired/, "a newer link replaces the older one");
    await b.go(fresh);
    assert.match((await b.submit(fresh, {})).text, /Email confirmed/, "opening the link alone doesn't use it up");
    assert.match((await b.submit(fresh, {})).text, /already used or has expired/);

    const res = await b.submit("/login", { email: ` ${email.toUpperCase()} `, password: PASSWORD });
    assert.equal(res.location, "/dashboard");
    const cookie = b.setCookie.find((c) => c.startsWith(COOKIE));
    for (const flag of [/HttpOnly/i, /Secure/i, /SameSite=lax/i, /Path=\/(;|$)/i]) assert.match(cookie, flag);
    const page = await b.go("/dashboard");
    assert.match(page.text, /Test Person’s workspace/);
    assert.doesNotMatch(page.text, /href="\/admin"/);
    assert.equal((await b.go("/login")).text.includes("Log in to MailVanta"), false, "login page is skipped when logged in");

    const stolen = new Browser();
    stolen.jar = new Map(b.jar);
    assert.equal((await b.submit("/dashboard", {})).location, "/login");
    assert.equal(b.jar.size, 0);
    assert.equal(await isLoggedIn(stolen), false, "logout ends the session on the server too");
  });

  test("logging in on a second device logs out the first", async () => {
    const { email, b: first } = await loggedIn();
    const second = new Browser();
    assert.equal((await second.submit("/login", { email, password: PASSWORD })).location, "/dashboard");
    assert.equal(await isLoggedIn(second), true);
    assert.equal(await isLoggedIn(first), false);
    const back = await first.go("/dashboard");
    assert.match(back.text + (back.location ?? ""), /login\?ended=1/);
    assert.match((await first.go("/login?ended=1")).text, /used to log in somewhere else/);
    const { rows } = await db.query("select count(*)::int n from sessions where user_id = (select id from users where email = $1)", [email]);
    assert.equal(rows[0].n, 1);
  });

  test("wrong password and unknown email get the same reply", async () => {
    const { email } = await verified();
    for (const e of [email, newEmail()]) assert.match((await new Browser().submit("/login", { email: e, password: "wrong password" })).text, /don’t match an account/);
  });

  test("registering a taken email reveals nothing and changes nothing", async () => {
    const { email, b } = await verified();
    const res = await new Browser().submit("/register", { name: "Attacker", email, password: "attacker pass" });
    assert.match(res.text, /Check your inbox/);
    await waitMail(email, "You already have a MailVanta account");
    assert.match((await b.submit("/login", { email, password: "attacker pass" })).text, /don’t match/);
    assert.equal((await b.submit("/login", { email, password: PASSWORD })).location, "/dashboard");
  });

  test("registering again before confirming keeps the first password and says so", async () => {
    const { email, b } = await registered();
    await b.submit("/register", { name: "Again", email, password: "second pass 2" });
    const mail = await waitMail(email, "Confirm your email address", 2);
    assert.match(mail.text, /first password still applies/);
    await b.submit(link(mail), {});
    assert.match((await b.submit("/login", { email, password: "second pass 2" })).text, /don’t match/);
    assert.equal((await b.submit("/login", { email, password: PASSWORD })).location, "/dashboard");
  });

  test("password reset", async () => {
    const { email, b } = await loggedIn();
    const other = new Browser();
    assert.match((await other.submit("/forgot-password", { email })).text, /Check your inbox/);
    const reset = link(await waitMail(email, "Reset your password"));
    assert.match((await other.submit(reset, { password: "short" })).text, /at least 8 characters/);
    assert.equal((await other.submit(reset, { password: "brand new pass" })).location, "/dashboard", "a reset also logs in");
    assert.equal(await isLoggedIn(other), true);
    assert.match((await other.submit(reset, { password: "another pass 2" })).text, /expired or was already used/);
    assert.equal(await isLoggedIn(b), false, "old sessions end");
    assert.match((await new Browser().submit("/login", { email, password: PASSWORD })).text, /don’t match/);
    assert.equal((await new Browser().submit("/login", { email, password: "brand new pass" })).location, "/dashboard");
  });

  test("password reset for an unknown email sends nothing but looks the same", async () => {
    const email = newEmail();
    assert.match((await new Browser().submit("/forgot-password", { email })).text, /Check your inbox/);
    await new Promise((r) => setTimeout(r, 1000));
    assert.equal(mailTo(email).length, 0);
  });

  test("expired links and expired sessions are refused", async () => {
    const { email, b, verifyLink } = await registered();
    const expire = (table) => db.query(`update ${table} set expires_at = now() - interval '1 second' where user_id = (select id from users where email = $1)`, [email]);
    await expire("email_tokens");
    assert.match((await b.submit(verifyLink, {})).text, /already used or has expired/);
    await db.query("update users set email_verified_at = now() where email = $1", [email]);
    await b.submit("/login", { email, password: PASSWORD });
    assert.equal(await isLoggedIn(b), true);
    await expire("sessions");
    assert.equal(await isLoggedIn(b), false);
  });

  test("a verification link can't be used to reset a password", async () => {
    const { b, verifyLink } = await registered();
    assert.match((await b.submit(verifyLink.replace("verify-email", "reset-password"), { password: "sneaky pass 1" })).text, /expired or was already used/);
  });

  test("login is rate limited per email, even from different addresses", async () => {
    const { email } = await verified();
    const tries = await Promise.all(Array.from({ length: 12 }, () => new Browser().submit("/login", { email, password: "wrong password" })));
    assert.equal(tries.filter((r) => /Too many attempts/.test(r.text)).length, 2);
    assert.match((await new Browser().submit("/login", { email, password: PASSWORD })).text, /Too many attempts/);
  });

  test("login is rate limited per address", async () => {
    const b = new Browser();
    await db.query("select 1");
    let blocked = 0;
    for (let i = 0; i < 6; i++) blocked += (await Promise.all(Array.from({ length: 9 }, () => b.submit("/login", { email: newEmail(), password: "wrong password" })))).filter((r) => /Too many attempts/.test(r.text)).length;
    assert.equal(blocked, 4);
  });

  test("admin is only for platform admins", async () => {
    const { email, b } = await loggedIn();
    const denied = await b.go("/admin");
    assert.match(denied.text, /This page doesn’t exist|NEXT_HTTP_ERROR_FALLBACK;404/);
    assert.doesNotMatch(denied.text, /Every workspace on MailVanta|<table/);
    const run = (action) => promisify(execFile)(process.execPath, ["scripts/admin.mjs", action, email], { env });
    await run("grant");
    const page = await b.go("/admin");
    assert.match(page.text, /Every workspace on MailVanta/);
    assert.match(page.text, new RegExp(email));
    assert.match(page.text, /href="\/admin"/);
    await run("revoke");
    assert.doesNotMatch((await b.go("/admin")).text, /Every workspace on MailVanta/);
  });

  test("removing a member ends their session", async () => {
    const { email, b } = await loggedIn();
    await db.query("delete from members where user_id = (select id from users where email = $1)", [email]);
    assert.equal(await isLoggedIn(b), false);
  });

  test("forms posted from another site are refused", async () => {
    const { email, b } = await verified();
    await b.submit("/login", { email, password: PASSWORD }, { origin: "https://evil.example" });
    assert.equal(b.jar.size, 0);
  });

  test("passwords and tokens are stored only as hashes and never logged", async () => {
    const { email, b } = await loggedIn();
    const { rows: [user] } = await db.query("select password_hash from users where email = $1", [email]);
    assert.match(user.password_hash, /^scrypt\$65536\$8\$2\$/);
    const { rowCount } = await db.query("select 1 from sessions where token_hash = $1", [b.jar.get(COOKIE)]);
    assert.equal(rowCount, 0);
    assert.ok(!log.includes(PASSWORD) && !log.includes(b.jar.get(COOKIE)) && !log.includes("scrypt$"));
  });
});
