// Shared set-up for the end-to-end tests. Each test file gets its own database, inbox and app server,
// so files can run at the same time and development data is never touched.
// Needs "npm run services" running and "npm run build" done.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { after, before } from "node:test";
import pg from "pg";
import { startInbox } from "../scripts/inbox.mjs";
import { runMigrations } from "../scripts/migrate.mjs";

export const COOKIE = "__Host-mailvanta_session", PASSWORD = "correct horse 1";
/** Pass as `pick` to submit the sidebar's Log out form. */
export const LOGOUT = Symbol("log out");

export function stack({ name, port, smtpPort, webPort, env: extra = {} }) {
  const BASE = `http://localhost:${port}`;
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname), "Tests only run against a local database");
  assert.match(name, /^mailvanta_test_\w+$/);
  const adminUrl = Object.assign(new URL(url), { pathname: "/postgres" }).href;
  const testUrl = Object.assign(new URL(url), { pathname: `/${name}` }).href;
  const env = { ...process.env, DATABASE_URL: testUrl, APP_URL: BASE, SMTP_HOST: "localhost", SMTP_PORT: String(smtpPort), ALLOW_REAL_EMAIL: "false", ALLOW_LOCAL_MAIL_SERVERS: "true", ...extra };
  let inbox, server, n = 0;
  const t = { BASE, env, log: "", db: null };

  before(async () => {
    const root = new pg.Client({ connectionString: adminUrl });
    await root.connect();
    await root.query(`drop database if exists ${name} with (force)`);
    await root.query(`create database ${name}`);
    await root.end();
    await runMigrations(testUrl);
    t.db = new pg.Pool({ connectionString: testUrl });
    t.db.on("error", () => {});
    inbox = await startInbox({ smtpPort, webPort });
    server = spawn(process.execPath, ["scripts/next.mjs", "start", "-p", String(port)], { env, cwd: "../frontend" });
    for (const s of [server.stdout, server.stderr]) s.on("data", (d) => (t.log += d));
    // Right after a build Windows may still be scanning the new files, so the first start can be slow.
    await until(() => fetch(BASE + "/login").then((r) => r.ok, () => false), "server start", 400);
  });
  after(async () => { server?.kill(); await t.db?.end(); await inbox?.stop(); });

  async function until(check, what, tries = 100) {
    for (let i = 0; i < tries; i++) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
    throw new Error(`Timed out: ${what}\n${t.log}`);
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
    /**
     * Fills in and posts a form on the page. Streaming means forms don't arrive in screen order, so a form is chosen
     * by content: `pick` (a string or several) must all appear in it; by default it's the form with a field for every
     * key given. The sidebar Log out form is only used when picked. Arrays become repeated fields; Files are uploaded.
     */
    async submit(path, fields, { headers = {}, pick } = {}) {
      const { text } = await this.go(path);
      const forms = [...text.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).filter((f) => !/role="search"/.test(f));
      const has = (f, bits) => bits.every((b) => f.includes(b));
      // The Log out button may be text or an icon with a label, so look for both.
      const isLogout = (f) => /(>|aria-label=")Log out(<|")/.test(f);
      const candidates = pick === LOGOUT ? forms.filter(isLogout) : pick ? forms.filter((f) => has(f, [pick].flat())) : forms.filter((f) => !isLogout(f));
      const html = pick ? candidates[0] : candidates.find((f) => has(f, Object.keys(fields).map((k) => `name="${k}"`))) ?? candidates[0];
      assert.ok(html, `No form${pick ? ` containing ${typeof pick === "symbol" ? pick.description : pick}` : ""} on ${path}`);
      const form = new FormData();
      const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
      for (const [tag] of html.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) form.append(decode(tag.match(/name="([^"]*)"/)[1]), decode(tag.match(/value="([^"]*)"/)?.[1] ?? ""));
      for (const [k, v] of Object.entries(fields)) {
        form.delete(k);
        for (const item of Array.isArray(v) ? v : [v]) item instanceof File ? form.append(k, item, item.name) : form.append(k, item);
      }
      return this.go(path, { method: "POST", body: form, headers: { origin: BASE, ...headers } });
    }
  }

  const newEmail = () => `user${++n}@example.com`;
  const matches = (subject, s) => !subject || (subject instanceof RegExp ? subject.test(s) : s === subject);
  const mailTo = (to, subject) => inbox.messages.filter((m) => m.to === to && matches(subject, m.subject));
  const link = (m) => { const u = new URL(m.text.match(/http\S+/)[0]); return u.pathname + u.search; };
  const CODE_MAIL = /^\d{6} is your MailVayu code$/;
  const code = (m) => m.text.match(/Your code: (\d{6})/)[1];
  const codePage = (email) => `/verify-email?email=${encodeURIComponent(email)}`;
  const RESET_MAIL = /^\d{6} is your MailVayu password reset code$/;
  const resetPage = (email) => `/reset-password?email=${encodeURIComponent(email)}`;
  const waitMail = (to, subject, count = 1) => until(() => mailTo(to, subject).length >= count && mailTo(to, subject)[0], `mail "${subject}" to ${to}`);

  async function registered(name = "Test Person") {
    const email = newEmail(), b = new Browser();
    const res = await b.submit("/register", { name, email, password: PASSWORD });
    assert.equal(res.location, codePage(email));
    return { email, b, code: code(await waitMail(email, CODE_MAIL)) };
  }
  async function verified(name) {
    const u = await registered(name);
    // Typed in another browser, so u.b stays logged out for tests that log in themselves.
    assert.equal((await new Browser().submit(codePage(u.email), { code: u.code })).location, "/dashboard");
    return u;
  }
  async function loggedIn(name) {
    const u = await verified(name);
    const res = await u.b.submit("/login", { email: u.email, password: PASSWORD });
    assert.equal(res.location, "/dashboard");
    await t.db.query("update workspaces set billing_status = 'trialing', trial_ends_at = now() + interval '7 days' where id in (select m.workspace_id from members m join users u on u.id = m.user_id where u.email = $1)", [u.email]);
    return u;
  }
  const isLoggedIn = async (b) => { const r = await b.go("/dashboard"); return r.status === 200 && r.text.includes("Emails sent"); };

  t.inbox = () => inbox;
  return Object.assign(t, { Browser, until, newEmail, mailTo, link, CODE_MAIL, code, codePage, RESET_MAIL, resetPage, waitMail, registered, verified, loggedIn, isLoggedIn });
}
