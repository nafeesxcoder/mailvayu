// End-to-end tests for accounts and login. See helpers.mjs for the set-up.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { describe, test } from "node:test";
import { promisify } from "node:util";
import { COOKIE, LOGOUT, PASSWORD, stack } from "./helpers.mjs";

const t = stack({ name: "mailvanta_test_auth", port: 3100, smtpPort: 1026, webPort: 8026 });
const { Browser, newEmail, mailTo, CODE_MAIL, code, codePage, RESET_MAIL, resetPage, waitMail, registered, verified, loggedIn, isLoggedIn, env } = t;

describe("auth", { concurrency: 4 }, () => {
  test("app pages need a login", async () => {
    for (const path of ["/dashboard", "/campaigns", "/campaigns/new", "/accounts", "/admin"]) {
      const res = await new Browser().go(path);
      assert.equal(res.status, 307, path);
      assert.equal(new URL(res.location, t.BASE).pathname, "/login", path);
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

  test("register, confirm with the emailed code, log in, log out", async () => {
    const { email, b, code: first } = await registered();
    assert.match((await b.go(codePage(email))).text, /6-digit code/);
    assert.equal((await b.submit("/login", { email, password: PASSWORD })).location, codePage(email), "unconfirmed login goes to the code page");
    assert.equal(b.jar.size, 0, "no session before the email is confirmed");
    const fresh = code(await waitMail(email, CODE_MAIL, 2));
    if (fresh !== first) assert.match((await b.submit(codePage(email), { code: first })).text, /wrong or has expired/, "a newer code replaces the older one");
    assert.match((await b.submit(codePage(email), { code: "12ab" })).text, /Enter the 6-digit code/);
    assert.equal((await b.submit(codePage(email), { code: ` ${fresh} ` })).location, "/dashboard", "a right code confirms and logs in");
    assert.equal(await isLoggedIn(b), true);
    assert.match((await new Browser().submit(codePage(email), { code: fresh })).text, /wrong or has expired/, "a code works once");
    await b.submit("/dashboard", {}, { pick: LOGOUT });

    const res = await b.submit("/login", { email: ` ${email.toUpperCase()} `, password: PASSWORD });
    assert.equal(res.location, "/dashboard");
    const cookie = b.setCookie.find((c) => c.startsWith(COOKIE));
    for (const flag of [/HttpOnly/i, /Secure/i, /SameSite=lax/i, /Path=\/(;|$)/i]) assert.match(cookie, flag);
    const page = await b.go("/dashboard");
    assert.match(page.text, /Test Person’s workspace/);
    assert.doesNotMatch(page.text, /href="\/admin"/);
    assert.equal((await b.go("/login")).text.includes("Log in to MailVayu"), false, "login page is skipped when logged in");

    const stolen = new Browser();
    stolen.jar = new Map(b.jar);
    assert.equal((await b.submit("/dashboard", {}, { pick: LOGOUT })).location, "/login");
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
    const { rows } = await t.db.query("select count(*)::int n from sessions where user_id = (select id from users where email = $1)", [email]);
    assert.equal(rows[0].n, 1);
  });

  test("wrong password and unknown email get the same reply", async () => {
    const { email } = await verified();
    for (const e of [email, newEmail()]) assert.match((await new Browser().submit("/login", { email: e, password: "wrong password" })).text, /don’t match an account/);
  });

  test("registering a taken email reveals nothing and changes nothing", async () => {
    const { email, b } = await verified();
    const res = await new Browser().submit("/register", { name: "Attacker", email, password: "attacker pass" });
    assert.equal(res.location, codePage(email), "same next step as a new sign-up");
    await waitMail(email, "You already have a MailVayu account");
    assert.equal(mailTo(email, CODE_MAIL).length, 1, "no new code for a confirmed account");
    assert.match((await b.submit("/login", { email, password: "attacker pass" })).text, /don’t match/);
    assert.equal((await b.submit("/login", { email, password: PASSWORD })).location, "/dashboard");
  });

  test("registering again before confirming keeps the first password and says so", async () => {
    const { email, b } = await registered();
    await b.submit("/register", { name: "Again", email, password: "second pass 2" });
    const mail = await waitMail(email, CODE_MAIL, 2);
    assert.match(mail.text, /first password still applies/);
    await new Browser().submit(codePage(email), { code: code(mail) });
    assert.match((await b.submit("/login", { email, password: "second pass 2" })).text, /don’t match/);
    assert.equal((await b.submit("/login", { email, password: PASSWORD })).location, "/dashboard");
  });

  test("password reset", async () => {
    const { email, b } = await loggedIn();
    const other = new Browser();
    assert.equal((await other.submit("/forgot-password", { email })).location, resetPage(email));
    const first = code(await waitMail(email, RESET_MAIL));
    assert.match((await other.submit(resetPage(email), {}, { pick: ">Send a new code<" })).text, /a new code is on its way/);
    const c = code(await waitMail(email, RESET_MAIL, 2));
    if (c !== first) assert.match((await other.submit(resetPage(email), { code: first, password: "brand new pass" })).text, /wrong or has expired/, "a newer code replaces the older one");
    assert.match((await other.submit(resetPage(email), { code: c, password: "short" })).text, /at least 8 characters/);
    assert.equal((await other.submit(resetPage(email), { code: c, password: "brand new pass" })).location, "/dashboard", "a reset also logs in");
    assert.equal(await isLoggedIn(other), true);
    assert.match((await new Browser().submit(resetPage(email), { code: c, password: "another pass 2" })).text, /wrong or has expired/, "a code works once");
    assert.equal(await isLoggedIn(b), false, "old sessions end");
    assert.match((await new Browser().submit("/login", { email, password: PASSWORD })).text, /don’t match/);
    assert.equal((await new Browser().submit("/login", { email, password: "brand new pass" })).location, "/dashboard");
  });

  test("password reset for an unknown email sends nothing but looks the same", async () => {
    const email = newEmail();
    assert.equal((await new Browser().submit("/forgot-password", { email })).location, resetPage(email));
    await new Promise((r) => setTimeout(r, 1000));
    assert.equal(mailTo(email).length, 0);
  });

  test("expired links and expired sessions are refused", async () => {
    const { email, b, code: c } = await registered();
    const expire = (table) => t.db.query(`update ${table} set expires_at = now() - interval '1 second' where user_id = (select id from users where email = $1)`, [email]);
    await expire("email_tokens");
    assert.match((await b.submit(codePage(email), { code: c })).text, /wrong or has expired/);
    await t.db.query("update users set email_verified_at = now() where email = $1", [email]);
    await b.submit("/login", { email, password: PASSWORD });
    assert.equal(await isLoggedIn(b), true);
    await expire("sessions");
    assert.equal(await isLoggedIn(b), false);
  });

  test("a sign-up code can't be used to reset a password", async () => {
    const { email, b, code: c } = await registered();
    assert.match((await b.submit(resetPage(email), { code: c, password: "sneaky pass 1" })).text, /wrong or has expired/);
  });

  test("reset code guesses are limited per address", async () => {
    const { email } = await verified();
    await new Browser().submit("/forgot-password", { email });
    const c = code(await waitMail(email, RESET_MAIL));
    const wrong = c === "000000" ? "111111" : "000000";
    const tries = await Promise.all(Array.from({ length: 6 }, () => new Browser().submit(resetPage(email), { code: wrong, password: "brand new pass" })));
    assert.equal(tries.filter((r) => /Too many attempts/.test(r.text)).length, 1);
    assert.match((await new Browser().submit(resetPage(email), { code: c, password: "brand new pass" })).text, /Too many attempts/);
  });

  test("code guesses are limited per address, even from different browsers", async () => {
    const { email, code: c } = await registered();
    const wrong = c === "000000" ? "111111" : "000000";
    const tries = await Promise.all(Array.from({ length: 6 }, () => new Browser().submit(codePage(email), { code: wrong })));
    assert.equal(tries.filter((r) => /Too many attempts/.test(r.text)).length, 1);
    assert.match((await new Browser().submit(codePage(email), { code: c })).text, /Too many attempts/, "even the right code waits");
    // Clear only this address's limit: tests run side by side and others count their own attempts.
    await t.db.query("delete from rate_limits where key = $1", [`verifyCode:${createHash("sha256").update(email).digest("hex")}`]);
    assert.equal((await new Browser().submit(codePage(email), { code: c })).location, "/dashboard");
  });

  test("a new code can be sent, and the reply never shows whether the account exists", async () => {
    const { email, code: c } = await registered();
    const b = new Browser();
    assert.match((await b.submit(codePage(email), {}, { pick: ">Send a new code<" })).text, /a new code is on its way/);
    const fresh = code(await waitMail(email, CODE_MAIL, 2));
    if (fresh !== c) assert.match((await b.submit(codePage(email), { code: c })).text, /wrong or has expired/);
    assert.equal((await b.submit(codePage(email), { code: fresh })).location, "/dashboard");

    const nobody = newEmail();
    assert.match((await b.submit(codePage(nobody), {}, { pick: ">Send a new code<" })).text, /a new code is on its way/);
    const { email: done } = await verified();
    assert.match((await b.submit(codePage(done), {}, { pick: ">Send a new code<" })).text, /a new code is on its way/);
    await new Promise((r) => setTimeout(r, 1000));
    assert.equal(mailTo(nobody).length, 0);
    assert.equal(mailTo(done, CODE_MAIL).length, 1, "a confirmed account gets no more codes");
  });

  test("login is rate limited per email, even from different addresses", async () => {
    const { email } = await verified();
    const tries = await Promise.all(Array.from({ length: 12 }, () => new Browser().submit("/login", { email, password: "wrong password" })));
    assert.equal(tries.filter((r) => /Too many attempts/.test(r.text)).length, 2);
    assert.match((await new Browser().submit("/login", { email, password: PASSWORD })).text, /Too many attempts/);
  });

  test("login is rate limited per address", async () => {
    const b = new Browser();
    await t.db.query("select 1");
    let blocked = 0;
    for (let i = 0; i < 6; i++) blocked += (await Promise.all(Array.from({ length: 9 }, () => b.submit("/login", { email: newEmail(), password: "wrong password" })))).filter((r) => /Too many attempts/.test(r.text)).length;
    assert.equal(blocked, 4);
  });

  test("admin is only for platform admins", async () => {
    const { email, b } = await loggedIn();
    const denied = await b.go("/admin");
    assert.match(denied.text, /This page doesn’t exist|NEXT_HTTP_ERROR_FALLBACK;404/);
    assert.doesNotMatch(denied.text, /Everything happening on MailVayu|<table/);
    const run = (action) => promisify(execFile)(process.execPath, ["scripts/admin.mjs", action, email], { env });
    await run("grant");
    const page = await b.go("/admin");
    assert.match(page.text, /Everything happening on MailVayu/);
    assert.match((await b.go(`/admin/users?q=${encodeURIComponent(email)}`)).text, new RegExp(email));
    assert.match(page.text, /href="\/admin"/);
    await run("revoke");
    assert.doesNotMatch((await b.go("/admin")).text, /Everything happening on MailVayu/);
  });

  test("removing a member ends their session", async () => {
    const { email, b } = await loggedIn();
    await t.db.query("delete from members where user_id = (select id from users where email = $1)", [email]);
    assert.equal(await isLoggedIn(b), false);
  });

  test("forms posted from another site are refused", async () => {
    const { email, b } = await verified();
    await b.submit("/login", { email, password: PASSWORD }, { headers: { origin: "https://evil.example" } });
    assert.equal(b.jar.size, 0);
  });

  test("passwords and tokens are stored only as hashes and never logged", async () => {
    const { email, b } = await loggedIn();
    const { rows: [user] } = await t.db.query("select password_hash from users where email = $1", [email]);
    assert.match(user.password_hash, /^scrypt\$65536\$8\$2\$/);
    const { rowCount } = await t.db.query("select 1 from sessions where token_hash = $1", [b.jar.get(COOKIE)]);
    assert.equal(rowCount, 0);
    assert.ok(!t.log.includes(PASSWORD) && !t.log.includes(b.jar.get(COOKIE)) && !t.log.includes("scrypt$"));
  });
});
