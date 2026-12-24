// End-to-end tests for connecting email IDs. A local test mail server stands in for Gmail, so nothing real is sent.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, test } from "node:test";
import { promisify } from "node:util";
import { stack } from "./helpers.mjs";

const SMTP = 1028;
const t = stack({ name: "mailvanta_test_accounts", port: 3102, smtpPort: SMTP, webPort: 8028 });
const { Browser, loggedIn } = t;

const SECRET = "app-pass-9f3k2";
const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const done = (res) => decodeURIComponent(new URL(res.location ?? "/", t.BASE).searchParams.get("done") ?? "");
const clean = (res) => res.text.replace(/<!-- -->/g, "");
const local = (email, extra = {}) => ({
  provider: "custom", email, fromName: "Rahul from Acme", password: SECRET, dailyLimit: "40", inUse: "yes",
  smtpHost: "localhost", smtpPort: String(SMTP), smtpSecurity: "none", imapHost: "", imapPort: "", imapSecurity: "ssl", ...extra,
});
const accountId = async (email) => (await q("select id from sending_accounts where email = $1", [email]))[0]?.id;
const setPlan = (email, plan) => promisify(execFile)(process.execPath, ["scripts/admin.mjs", "plan", email, plan], { env: t.env });

async function user() {
  const u = await loggedIn();
  u.b.email = u.email;
  return u.b;
}
let n = 0;
const address = () => `sender${++n}@acme.test`;

describe("email accounts", { concurrency: 4 }, () => {
  test("pages need a login", async () => {
    for (const path of ["/accounts", "/accounts/new"]) assert.equal((await new Browser().go(path)).status, 307, path);
  });

  test("empty state shows the plan", async () => {
    const b = await user();
    const page = clean(await b.go("/accounts"));
    assert.match(page, /No email IDs yet/);
    assert.match(page, /0 of 10<\/b> email IDs on the Trial plan/);
    const dashboard = clean(await b.go("/dashboard"));
    assert.match(dashboard, /No email IDs connected yet/);
    assert.match(dashboard, /href="\/mail"/);
    assert.doesNotMatch(dashboard, /href="\/(inbox|sent)"/, "Inbox and Sent live in the mail app now");
  });

  test("connect, edit, test email, pause and remove", async () => {
    const b = await user();
    const email = address();
    assert.equal(done(await b.submit("/accounts/new", local(email))), `${email} is connected and working.`);
    const id = await accountId(email);
    const list = clean(await b.go("/accounts"));
    assert.match(list, new RegExp(email.replace(".", "\\.")));
    assert.match(list, /Connected/);
    assert.match(list, /1 of 10<\/b>/);
    assert.match(list, /40<\/b> emails a day/);

    // The password is encrypted and never sent back to the browser.
    const [{ password_enc }] = await q("select password_enc from sending_accounts where id = $1", [id]);
    assert.match(password_enc, /^v1:/);
    assert.ok(!password_enc.includes(SECRET));
    const page = (await b.go(`/accounts/${id}`)).text;
    assert.ok(!page.includes(SECRET) && !page.includes(password_enc));
    assert.ok(!t.log.includes(SECRET));

    // Editing with the password left empty keeps the saved one.
    assert.equal(done(await b.submit(`/accounts/${id}`, { ...local(email), password: "", dailyLimit: "30" })), `${email} is saved and working.`);
    assert.equal((await q("select daily_limit from sending_accounts where id = $1", [id]))[0].daily_limit, 30);

    // A new email ID warms up: 40% of its limit in week one, 70% in week two, then all of it.
    const today = async () => Number(clean(await b.go("/accounts")).match(/Warming up: (\d+) a day now/)?.[1] ?? clean(await b.go("/accounts")).match(/Up to (\d+) a day/)?.[1]);
    assert.equal(done(await b.submit(`/accounts/${id}`, { ...local(email), password: "", dailyLimit: "30", inUse: "no" })), `${email} is saved and working.`);
    assert.ok((await q("select warmup_started_at from sending_accounts where id = $1", [id]))[0].warmup_started_at, "a new ID starts warming up");
    assert.equal(await today(), 12);
    await q("update sending_accounts set warmup_started_at = now() - interval '8 days' where id = $1", [id]);
    assert.equal(await today(), 21);
    await q("update sending_accounts set warmup_started_at = now() - interval '15 days' where id = $1", [id]);
    assert.equal(await today(), 30);
    await b.submit(`/accounts/${id}`, { ...local(email), password: "", dailyLimit: "30", inUse: "yes" });
    assert.equal((await q("select warmup_started_at from sending_accounts where id = $1", [id]))[0].warmup_started_at, null, "an ID in regular use sends its full limit");

    const sent = await b.submit(`/accounts/${id}`, { to: "me@acme.test" });
    assert.match(sent.text, /Test email sent to me@acme\.test/);
    const mail = await t.until(() => t.inbox().messages.find((m) => m.to === "me@acme.test"), "test email");
    assert.equal(mail.subject, "MailVayu test email");
    assert.equal(mail.fromHeader, "Rahul from Acme");

    assert.match((await b.submit(`/accounts/${id}`, {}, { pick: ">Check connection<" })).text, /is working/);

    await b.submit(`/accounts/${id}`, {}, { pick: ">Pause sending<" });
    assert.match(clean(await b.go("/accounts")), /Paused/);
    assert.match((await b.go(`/accounts/${id}`)).text, /Resume sending/);
    await b.submit(`/accounts/${id}`, {}, { pick: ">Resume sending<" });
    assert.equal((await q("select status from sending_accounts where id = $1", [id]))[0].status, "active");

    assert.match(done(await b.submit(`/accounts/${id}`, {}, { pick: ">Remove email ID<" })), /Email ID removed/);
    assert.equal(await accountId(email), undefined);
  });

  test("a wrong password or unreachable server saves nothing", async () => {
    const b = await user();
    const email = address();
    assert.match((await b.submit("/accounts/new", local(email, { password: "wrong-password" }))).text, /rejected the username or password/);
    assert.match((await b.submit("/accounts/new", local(email, { imapHost: "localhost", imapPort: "1499" }))).text, /IMAP: couldn’t connect to localhost:1499/);
    assert.match((await b.submit("/accounts/new", local(email, { smtpHost: "no-such-host.invalid" }))).text, /doesn’t exist/);
    assert.match((await b.submit("/accounts/new", local(email, { smtpPort: "22" }))).text, /Port 22 isn’t used for SMTP/);
    assert.equal(await accountId(email), undefined);
  });

  test("checks the form and the daily limit", async () => {
    const b = await user();
    const bad = await b.submit("/accounts/new", local("nope", { dailyLimit: "0" }));
    assert.match(bad.text, /Enter a valid email address/);
    assert.match(bad.text, /Use at least 1/);
    assert.ok(!bad.text.includes(SECRET), "the password isn't echoed back");

    // Only the address and password are needed: the sender name, daily limit and "in use" are filled in.
    const plain = `rahul.sharma${++n}@acme.test`;
    assert.match(done(await b.submit("/accounts/new", local(plain, { fromName: "", dailyLimit: "", inUse: "" }))), /connected and working/);
    assert.deepEqual(await q("select from_name, daily_limit, warmup_started_at from sending_accounts where email = $1", [plain]), [{ from_name: "Rahul Sharma", daily_limit: 50, warmup_started_at: null }]);
    const team = `team${++n}@acme.test`;
    await b.submit("/accounts/new", local(team, { fromName: "" }));
    assert.equal((await q("select from_name from sending_accounts where email = $1", [team]))[0].from_name, "Test Person", "an address that isn't a name uses the owner's name");
    // With "find it automatically", an address whose mail server can't be found asks for the details.
    const unknown = await b.submit("/accounts/new", { email: `someone@no-mail-here-${n}.invalid`, password: SECRET });
    assert.match(unknown.text, /couldn’t find this email’s mail server/);
    assert.match(unknown.text, /Choose where this email is hosted/);
    assert.match((await b.submit("/accounts/new", local(address(), { dailyLimit: "51" }))).text, /The Trial plan allows up to 50 a day per email ID/);
    const email = address();
    await b.submit("/accounts/new", local(email));
    assert.match((await b.submit("/accounts/new", local(email))).text, /already connected/);
  });

  test("the plan limits how many email IDs can be connected", async () => {
    const b = await user();
    for (let i = 0; i < 10; i++) assert.match(done(await b.submit("/accounts/new", local(address()))), /connected and working/);
    assert.match((await b.go("/accounts/new")).text, /Plan limit reached/);
    assert.match(clean(await b.go("/accounts")), /10 of 10<\/b>/);
    // Posting the save form with no id would create a new one; the server still refuses.
    const fourth = address();
    const [{ id: some }] = await q("select s.id from sending_accounts s join members m on m.workspace_id = s.workspace_id join users u on u.id = m.user_id where u.email = $1 limit 1", [b.email]);
    assert.match((await b.submit(`/accounts/${some}`, { ...local(fourth), id: "" })).text, /The Trial plan allows 10 email IDs/);
    assert.equal(await accountId(fourth), undefined);

    await setPlan(b.email, "pro");
    assert.match(clean(await b.go("/accounts")), /10 of 600<\/b> email IDs on the Pro plan/);
    assert.match((await b.submit("/accounts/new", local(fourth, { dailyLimit: "900" }))).text, /allows about 200 a day/, "safe daily limits apply on every plan");
    assert.match(done(await b.submit("/accounts/new", local(fourth, { dailyLimit: "200" }))), /connected and working/);
  });

  test("one workspace can never see or use another's email IDs", async () => {
    const a = await user(), b = await user();
    const email = address();
    await a.submit("/accounts/new", local(email));
    const id = await accountId(email);
    await b.submit("/accounts/new", local(address()));
    const mine = (await q("select s.id from sending_accounts s join members m on m.workspace_id = s.workspace_id join users u on u.id = m.user_id where u.email = $1", [b.email]))[0].id;

    assert.doesNotMatch((await b.go("/accounts")).text, new RegExp(email));
    assert.doesNotMatch((await b.go(`/accounts/${id}`)).text, new RegExp(email));
    assert.match((await b.submit(`/accounts/${mine}`, { ...local(email), id })).text, /no longer exists/);
    assert.match((await b.submit(`/accounts/${mine}`, { id, to: "x@acme.test" })).text, /no longer exists/);
    await b.submit(`/accounts/${mine}`, { id }, { pick: ">Pause sending<" });
    await b.submit(`/accounts/${mine}`, { id }, { pick: ">Remove email ID<" });
    const [row] = await q("select status, from_name from sending_accounts where id = $1", [id]);
    assert.deepEqual(row, { status: "active", from_name: "Rahul from Acme" });
  });

  test("pricing page shows the rupee plans", async () => {
    const page = clean(await new Browser().go("/pricing"));
    for (const m of [/₹299/, /₹699/, /₹1,199/, /₹1,999/, /100 email IDs/, /300 email IDs/, /600 email IDs/, /1,000 email IDs/, /About 9,000 emails a day/, /7 days for ₹1/, /Starter renews at ₹299/]) assert.match(page, m);
    assert.doesNotMatch(page, /GST|yearly/i, "no GST is charged and there are no yearly plans");
  });
});
