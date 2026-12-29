// End-to-end tests for campaigns and sending. The sending worker's tick() is called directly so every step
// is deterministic; pages and public links are checked over HTTP against the built app.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { stack } from "./helpers.mjs";

const SMTP = 1030;
const t = stack({ name: "mailvanta_test_campaigns", port: 3103, smtpPort: SMTP, webPort: 8030 });
const { loggedIn } = t;
let C, W, S, K;

before(async () => {
  Object.assign(process.env, { DATABASE_URL: t.env.DATABASE_URL, APP_URL: t.BASE, SEND_INTERVAL_SECONDS: "0", ALLOW_REAL_EMAIL: "false" });
  C = await import("../src/campaigns/index.ts");
  W = await import("../src/sending/worker.ts");
  S = await import("../src/secrets.ts");
  K = await import("../src/contacts/index.ts");
});
after(async () => { await globalThis.mailvantaPool?.end(); });

const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const clean = (res) => res.text.replace(/<!-- -->/g, "");
const mail = () => t.inbox().messages;
const to = (address) => mail().filter((m) => m.to === address);
let n = 0;

/** A logged-in user with a postal address, a list of contacts and some connected email IDs. */
async function setup({ people, limits = [50], postal = true }) {
  const u = await loggedIn();
  const [{ workspace_id: ws }] = await q("select workspace_id from members m join users u on u.id = m.user_id where u.email = $1", [u.email]);
  if (postal) assert.match((await u.b.submit("/settings", { name: "Acme", postalAddress: "Acme Pvt Ltd, 12 MG Road, Bengaluru 560001" })).text, /Settings saved/);
  const csv = ["email,first name", ...people.map((p) => (typeof p === "string" ? `${p},` : `${p.email},${p.first}`))].join("\n");
  await K.importContacts(ws, new File([csv], "p.csv", { type: "text/csv" }), { newList: "Leads" });
  const [{ id: listId }] = await q("select id from lists where workspace_id = $1 and name = 'Leads'", [ws]);
  for (const limit of limits) {
    const res = await u.b.submit("/accounts/new", { provider: "custom", inUse: "yes", email: `id${++n}@acme.test`, fromName: "Rahul", password: "pw", dailyLimit: String(limit), smtpHost: "localhost", smtpPort: String(SMTP), smtpSecurity: "none", imapHost: "", imapPort: "", imapSecurity: "ssl" });
    assert.equal(res.status, 303, "email ID connected");
  }
  const accounts = (await q("select id, email from sending_accounts where workspace_id = $1 order by created_at", [ws]));
  return { ...u, ws, listId, accounts, accountIds: accounts.map((a) => a.id) };
}

function draft(s, extra = {}) {
  return { name: "Launch", listId: s.listId, accountIds: s.accountIds, subject: "Hello {{first_name|there}}", heading: "Websites that sell",
    body: "Hi {{first_name|there}},\n\nWe build websites for {{company|your team}}.", buttonText: "See our work", buttonUrl: "https://example.com/offer", trackOpens: true, trackClicks: true, ...extra };
}
async function launch(s, extra) {
  const saved = await C.saveDraft(s.ws, null, draft(s, extra));
  assert.ok(saved.id, JSON.stringify(saved));
  const res = await C.launch(s.ws, saved.id, null);
  assert.equal(res.done, "Campaign is sending.", JSON.stringify(res));
  return saved.id;
}
async function drain(times = 5) {
  for (let i = 0; i < times; i++) { await q("update campaign_recipients set next_attempt_at = now() where status = 'pending' and coalesce(last_error, '') not like '%Try again later%'"); await W.tick(); }
}
const status = async (id) => (await q("select status from campaigns where id = $1", [id]))[0].status;

describe("campaigns", { concurrency: 1 }, () => {
  test("each email ID sends to the next people who were never emailed, up to its daily limit", async () => {
    const people = [{ email: "asha@x1.test", first: "Asha" }, "bob@x1.test", "c3@x1.test", "c4@x1.test", "c5@x1.test"];
    const s = await setup({ people, limits: [2, 2] });
    const [one, two] = s.accountIds;
    const id = await launch(s, { accountIds: [one] });
    await drain(3);

    const emails = people.map((p) => (typeof p === "string" ? p : p.email));
    let got = emails.flatMap(to);
    assert.deepEqual(got.map((m) => m.to).sort(), ["asha@x1.test", "bob@x1.test"], "the first two on the list, in Contacts order");
    assert.ok(got.every((m) => m.fromAddress === s.accounts[0].email), "all from the chosen ID");
    assert.equal(await status(id), "completed", "done once its batch has gone");

    // The next email from another ID goes to the next people; the used-up ID is refused until tomorrow.
    const next = await launch(s, { accountIds: [two], name: "Next" });
    await drain(3);
    got = emails.flatMap(to);
    assert.equal(got.length, 4);
    assert.equal(new Set(got.map((m) => m.to)).size, 4, "nobody got it twice");
    assert.deepEqual((await q("select email from campaign_recipients where campaign_id = $1 order by email", [next])).map((r) => r.email), ["c3@x1.test", "c4@x1.test"]);
    const third = await C.saveDraft(s.ws, null, draft(s, { accountIds: [one] }));
    assert.match((await C.launch(s.ws, third.id, null)).error, /sent all its emails for today/);

    const asha = to("asha@x1.test")[0];
    if (asha) {
      assert.equal(asha.subject, "Hello Asha");
      assert.match(asha.text, /Hi Asha,/);
    }
    const bob = to("bob@x1.test")[0] ?? got.find((m) => m.to !== "asha@x1.test");
    assert.ok(got.some((m) => m.subject === "Hello there"), "fallback used when there's no first name");
    assert.match(bob.html, /Acme Pvt Ltd, 12 MG Road/);
    assert.match(bob.text, /just reply "stop"\.$/, "every email says how to stop them");
    assert.match(bob.text, /for your team\./);
    assert.equal(bob.listUnsubscribe, undefined, "no bulk-mail header");
    assert.doesNotMatch(bob.html, /\/u\/|unsubscribe/i, "no unsubscribe link to a shared domain");

    // The next day the ID can send again, and only the last person is left.
    await q("update account_daily set day = day - 1 where account_id = any($1::uuid[])", [s.accountIds]);
    assert.equal((await C.launch(s.ws, third.id, null)).done, "Campaign is sending.");
    await drain(2);
    assert.equal(emails.flatMap(to).length, 5, "the fifth goes out the next day");
    assert.deepEqual((await q("select email from campaign_recipients where campaign_id = $1", [third.id])).map((r) => r.email), ["c5@x1.test"]);
    const fourth = await C.saveDraft(s.ws, null, draft(s, { accountIds: [two] }));
    assert.match((await C.launch(s.ws, fourth.id, null)).error, /Everyone on this list has already been emailed/);
    assert.ok((await C.launch(s.ws, id, null)).error, "a sent email can't be sent twice");
    // Sent emails leave the Send emails page, which keeps drafts and what's still going out; the email's own page stays.
    assert.doesNotMatch(clean(await s.b.go("/campaigns")), new RegExp(`/campaigns/${id}"`));
    assert.match(clean(await s.b.go(`/campaigns/${id}`)), /Sent/);
    const dash = clean(await s.b.go("/dashboard"));
    assert.match(dash, /Emails sent<\/dt><dd>5</);
  });

  test("unsubscribe, open and click links", async () => {
    const s = await setup({ people: [{ email: "una@x2.test", first: "Una" }] });
    await launch(s);
    await drain(1);
    const m = to("una@x2.test")[0];
    // Links in emails sent before opting out became reply-based keep working.
    const L = await import("../src/sending/links.ts");
    const [{ id: rid }] = await q("select id from campaign_recipients where email = 'una@x2.test'");
    const unsubscribe = L.unsubscribePage(rid);
    const oneClick = L.unsubscribeOneClick(rid);
    const pixel = m.html.match(/src="(http:\/\/localhost:3103\/api\/t\/o\/[^"]+)"/)[1];
    const click = m.html.match(/href="(http:\/\/localhost:3103\/api\/t\/c\/[^"]+)"/)[1].replace(/&amp;|&#38;/g, "&");

    const img = await fetch(pixel);
    assert.equal(img.headers.get("content-type"), "image/gif");
    const go = await fetch(click, { redirect: "manual" });
    assert.equal(go.status, 302);
    assert.equal(go.headers.get("location"), "https://example.com/offer");
    assert.equal((await fetch(click.replace("example.com", "evil.example"), { redirect: "manual" })).status, 404, "the tracker isn't an open redirect");
    const [r] = await q("select opened_at, clicked_at from campaign_recipients where email = 'una@x2.test'");
    assert.ok(r.opened_at && r.clicked_at);

    assert.match(clean(await new t.Browser().go(unsubscribe.replace(t.BASE, ""))), /Unsubscribe from Acme\?/);
    const post = await fetch(oneClick, { method: "POST", body: "List-Unsubscribe=One-Click", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://mail.google.com" } });
    assert.equal(post.status, 200, "one-click works from another site, as mail apps need");
    assert.deepEqual(await q("select reason from suppressions where workspace_id = $1 and email = 'una@x2.test'", [s.ws]), [{ reason: "unsubscribed" }]);
    assert.match(clean(await new t.Browser().go(unsubscribe.replace(t.BASE, ""))), /You’re unsubscribed/);
    assert.match(clean(await new t.Browser().go("/u/not-a-token")), /This link doesn’t work/);
    const forged = unsubscribe.replace(/\.[\w-]+$/, ".AAAAAAAAAAAAAAAAAAAAAA");
    assert.equal((await fetch(forged.replace("/u/", "/api/unsubscribe/"), { method: "POST" })).status, 404);

    const again = await C.saveDraft(s.ws, null, draft(s));
    assert.match((await C.launch(s.ws, again.id, null)).error, /nobody who can be emailed/);
  });

  test("bounces, temporary failures and broken email IDs", async () => {
    const s = await setup({ people: ["bounce1@x3.test", "tempfail1@x3.test", "ok1@x3.test", "ok2@x3.test"], limits: [50, 50] });
    await q("update sending_accounts set password_enc = $1 where id = $2", [S.encrypt("wrong-password"), s.accountIds[0]]);
    // The broken ID's own email stops it; the bounces and retries come from an email sent by the working ID.
    const id = await launch(s, { accountIds: [s.accountIds[1]] });
    await drain(6);
    const failing = await launch(s, { listId: "", toText: "late@x3.test", accountIds: [s.accountIds[0]], name: "Broken" });
    await drain(2);
    assert.equal((await q("select status from campaign_recipients where campaign_id = $1", [failing]))[0].status, "pending", "kept for when the ID is fixed");

    const rows = Object.fromEntries((await q("select email, status, attempts, bounced_at, last_error, account_id from campaign_recipients where campaign_id = $1", [id])).map((r) => [r.email, r]));
    assert.equal(rows["bounce1@x3.test"].status, "failed");
    assert.ok(rows["bounce1@x3.test"].bounced_at);
    assert.deepEqual(await q("select reason from suppressions where workspace_id = $1 and email = 'bounce1@x3.test'", [s.ws]), [{ reason: "bounced" }]);
    assert.equal(rows["tempfail1@x3.test"].status, "pending", "a temporary failure is retried later");
    assert.match(rows["tempfail1@x3.test"].last_error, /Try again later/);
    for (const ok of ["ok1@x3.test", "ok2@x3.test"]) {
      assert.equal(rows[ok].status, "sent");
      assert.equal(rows[ok].account_id, s.accountIds[1], "from the chosen ID");
    }
    const [broken] = await q("select status, last_error from sending_accounts where id = $1", [s.accountIds[0]]);
    assert.equal(broken.status, "error");
    assert.match(broken.last_error, /rejected the username or password/);
    assert.match(clean(await s.b.go(`/campaigns/${id}`)), /Try again later/);
  });

  test("an email interrupted mid-send is never sent again", async () => {
    const s = await setup({ people: ["stuck@x4.test", "fine@x4.test"] });
    const id = await launch(s);
    await q("update campaign_recipients set status = 'sending', next_attempt_at = now() - interval '20 minutes' where campaign_id = $1 and email = 'stuck@x4.test'", [id]);
    await drain(2);
    assert.deepEqual(await q("select status from campaign_recipients where email = 'stuck@x4.test'"), [{ status: "failed" }]);
    assert.equal(to("stuck@x4.test").length, 0);
    assert.equal(to("fine@x4.test").length, 1);
  });

  test("launch needs every piece, and suppressed people are skipped", async () => {
    const s = await setup({ people: ["keep@x5.test", "blocked@x5.test", "later@x5.test"], postal: false });
    await s.b.submit("/contacts/suppressed", { email: "blocked@x5.test" }, { pick: ">Add to list<" });
    const saved = await C.saveDraft(s.ws, null, draft(s, { name: "", subject: "", accountIds: [] }));
    const problems = (await C.launchProblems(s.ws, saved.id)).join(" ");
    for (const m of [/subject line/, /email ID to send from/]) assert.match(problems, m);
    assert.doesNotMatch(problems, /postal address/, "a postal address is optional");
    assert.equal((await q("select name from campaigns where id = $1", [saved.id]))[0].name, "Untitled email", "a campaign is named after its subject");
    assert.match((await s.b.submit("/settings", { name: "Acme", postalAddress: "short" })).text, /Enter your full postal address/);

    assert.match((await s.b.submit("/settings", { name: "Acme", postalAddress: "" })).text, /Settings saved/);
    const id = await launch(s);
    assert.deepEqual((await q("select email from campaign_recipients where campaign_id = $1 order by email", [id])).map((r) => r.email), ["keep@x5.test", "later@x5.test"]);
    await s.b.submit("/contacts/suppressed", { email: "later@x5.test" }, { pick: ">Add to list<" });
    await drain(2);
    assert.equal(to("later@x5.test").length, 0, "blocked after queueing is still skipped");
    const [kept] = to("keep@x5.test");
    assert.match(kept.text, /\n\nIf you’d rather not hear from me again, just reply "stop"\.$/, "without an address the footer is just the line on how to stop");
    assert.doesNotMatch(kept.text, / · /);
    assert.deepEqual(await q("select status from campaign_recipients where email = 'later@x5.test'"), [{ status: "skipped" }]);
  });

  test("files go with every email and the test email; programs, big files and other workspaces are refused", async () => {
    const s = await setup({ people: [{ email: "a1@x9.test", first: "Asha" }, "a2@x9.test"], limits: [50] });
    const saved = await C.saveDraft(s.ws, null, draft(s, { name: "", heading: "", buttonText: "", buttonUrl: "", body: "Hi {{first_name|there}},\n\nOur brochure is attached. See https://example.com/work." }));
    assert.equal((await q("select name from campaigns where id = $1", [saved.id]))[0].name, "Hello [First name]", "named after its subject");
    const pdf = () => new File(["%PDF-1.4 brochure"], "brochure.pdf", { type: "application/pdf" });
    const added = await C.addCampaignFiles(s.ws, saved.id, [pdf()]);
    assert.deepEqual(added.files.map((f) => [f.filename, f.size]), [["brochure.pdf", 17]]);
    assert.match((await C.addCampaignFiles(s.ws, saved.id, [new File(["MZ"], "setup.exe")])).error, /can’t be attached/, "programs are refused");
    assert.match((await C.addCampaignFiles(s.ws, saved.id, [new File([new Uint8Array(15 * 1024 * 1024)], "big.zip")])).error, /15 MB/);
    assert.match((await C.addCampaignFiles(s.ws, saved.id, Array.from({ length: 10 }, (_, i) => new File(["x"], `f${i}.txt`)))).error, /up to 10 files/);
    const two = await C.addCampaignFiles(s.ws, saved.id, [new File(["notes"], "notes.txt", { type: "text/plain" })]);
    assert.equal(two.files.length, 2);
    assert.deepEqual((await C.removeCampaignFile(s.ws, saved.id, two.files[1].id)).files.map((f) => f.filename), ["brochure.pdf"]);
    const other = await setup({ people: ["z@x9.test"], limits: [] });
    assert.match((await C.addCampaignFiles(other.ws, saved.id, [pdf()])).error, /no longer exists/, "another workspace can't add files");
    assert.match((await C.removeCampaignFile(other.ws, saved.id, two.files[0].id)).error, /no longer exists/);

    assert.match((await C.sendTest(s.ws, saved.id, "boss@x9.test")).done, /Test sent/);
    const testMail = await t.until(() => to("boss@x9.test")[0], "test email");
    assert.deepEqual(testMail.attachments.map((a) => a.filename), ["brochure.pdf"]);
    assert.equal((await C.launch(s.ws, saved.id, null)).done, "Campaign is sending.");
    await drain();
    const got = await t.until(() => to("a1@x9.test")[0], "campaign email");
    assert.deepEqual(got.attachments.map((a) => a.filename), ["brochure.pdf"], "every email carries the file");
    assert.match(got.html, /<a href="https:\/\/example\.com\/work">https:\/\/example\.com\/work<\/a>\./, "web addresses become plain links");
    assert.doesNotMatch(got.html, /border-radius/, "a plain email, like one written in Gmail");
    assert.match(got.html, /just reply &#34;stop&#34;/);
    assert.match(got.html, /12 MG Road/);
    assert.match((await C.addCampaignFiles(s.ws, saved.id, [pdf()])).error, /already been sent/);
  });

  test("a campaign email looks like a personal email: no tracking picture or tracked links unless asked for", async () => {
    const s = await setup({ people: [{ email: "p1@x11.test", first: "Asha" }], limits: [50] });
    // Written in the one-step composer, which leaves open tracking off.
    const saved = await C.saveDraft(s.ws, null, { name: "", listId: s.listId, accountIds: s.accountIds, subject: "Quick question", heading: "", body: "Hi {{first_name|there}},\n\nAre you the right person to talk to about your website?\n\nThanks,\nRahul", buttonText: "", buttonUrl: "" });
    assert.deepEqual(await q("select track_opens, track_clicks from campaigns where id = $1", [saved.id]), [{ track_opens: false, track_clicks: false }]);
    assert.equal((await C.launch(s.ws, saved.id, null)).done, "Campaign is sending.");
    await drain();
    const m = await t.until(() => to("p1@x11.test")[0], "campaign email");
    assert.match(m.html, /^<div style="font-family:Arial,Helvetica,sans-serif">\n<div dir="ltr">Hi Asha,<br><br>Are you the right person to talk to about your website\?<br><br>Thanks,<br>Rahul<\/div>/, "lines, the way Gmail writes them, in one plain font");
    assert.doesNotMatch(m.html, /<img|\/api\/t\//, "no hidden picture and no tracked links");
    assert.doesNotMatch(m.html, /max-width|<p |<table|<!doctype/i, "no page layout");
    // The address and a way to stop the emails, as the law asks, but nothing that marks it as bulk mail.
    assert.match(m.html, /12 MG Road[\s\S]*just reply &#34;stop&#34;/);
    assert.equal(m.listUnsubscribe, undefined);
    assert.doesNotMatch(m.html, /mailvayu|localhost|unsubscribe/i, "no link to MailVayu at all");
    assert.match(m.text, /^Hi Asha,\n\nAre you the right person/);
    // Opens and clicks weren't tracked, so they read Off rather than 0%.
    assert.match(clean(await s.b.go(`/campaigns/${saved.id}`)), /Opened[\s\S]*?>Off<[\s\S]*?Clicked[\s\S]*?>Off</);
    assert.doesNotMatch(clean(await s.b.go("/campaigns")), new RegExp(`/campaigns/${saved.id}"`), "a sent email leaves Send emails");
    const dashboard = clean(await s.b.go("/dashboard"));
    assert.match(dashboard, /Opened<\/dt><dd>Off/, "the dashboard chart says Off too");
    assert.match(dashboard, /Clicked<\/dt><dd>Off/);
  });

  test("a scheduled campaign paused by the MailVayu team resumes as scheduled, and then sends", async () => {
    const s = await setup({ people: ["k1@x13.test"] });
    const saved = await C.saveDraft(s.ws, null, draft(s, { heading: "", buttonText: "", buttonUrl: "" }));
    await C.launch(s.ws, saved.id, new Date(Date.now() + 86_400_000).toISOString());
    // The owner console's Pause works on scheduled campaigns too.
    await q("update campaigns set status = 'paused' where id = $1", [saved.id]);
    assert.equal((await C.changeStatus(s.ws, saved.id, "resume")).done, "Resumed. It starts at its scheduled time.");
    assert.equal(await status(saved.id), "scheduled", "not finished with nobody sent");
    // Paused again and resumed after its time: it starts at once and sends.
    await q("update campaigns set status = 'paused', scheduled_at = now() - interval '1 minute' where id = $1", [saved.id]);
    assert.equal((await C.changeStatus(s.ws, saved.id, "resume")).done, "Sending resumed.");
    await drain();
    assert.equal(to("k1@x13.test").length, 1);
    assert.equal(await status(saved.id), "completed");
  });

  test("writing a campaign shows how many emails each ID has sent today, and no ID is chosen until you choose one", async () => {
    const s = await setup({ people: ["r1@x13.test"], limits: [50, 40, 30] });
    const today = "(now() at time zone 'Asia/Kolkata')::date";
    await q(`insert into account_daily (account_id, day, sent) values ($1, ${today}, 37), ($2, ${today}, 40)`, [s.accountIds[0], s.accountIds[1]]);
    const page = (await s.b.go("/campaigns/new")).text.replace(/<!-- -->/g, "");
    assert.match(page, /<li class="is-used">[\s\S]*?<b>37<\/b> of 50 sent today/);
    assert.match(page, /<li class="is-full">[\s\S]*?All 40 sent today/);
    assert.match(page, /<b>0<\/b> of 30 sent today/);
    const ticks = [...page.matchAll(/<input type="radio" name="from-id"( checked="")?\/>\s*<span class="from-id"><span>([^<]+)</g)].map((m) => [m[2], !!m[1]]);
    assert.deepEqual(ticks, [[s.accounts[0].email, false], [s.accounts[1].email, false], [s.accounts[2].email, false]], "one choice at a time, and none made yet");
    assert.match(page, /<textarea class="composer-to"/, "people are pasted into To");
    // An email ID that stopped working stays in the list with its reason, never just disappears.
    await q("update sending_accounts set status = 'error', last_error = 'SMTP: Google rejected the login.' where id = $1", [s.accountIds[2]]);
    const after = (await s.b.go("/campaigns/new")).text.replace(/<!-- -->/g, "");
    assert.match(after, new RegExp(`<li class="is-broken">[\\s\\S]*?${s.accounts[2].email}[\\s\\S]*?Google rejected the login\\.[\\s\\S]*?href="/accounts/${s.accountIds[2]}">Check and fix`));
  });

  test("drafts have an Edit button; a finished campaign can be sent again as a new draft", async () => {
    const s = await setup({ people: ["r1@x12.test"], limits: [50] });
    const plain = { heading: "", buttonText: "", buttonUrl: "" };
    const draftId = (await C.saveDraft(s.ws, null, draft(s, { ...plain, subject: "Still a draft" }))).id;
    const sentId = (await C.saveDraft(s.ws, null, draft(s, { ...plain, subject: "Sent one", body: "Hello again" }))).id;
    await C.addCampaignFiles(s.ws, sentId, [new File(["%PDF-1.4 rates"], "rates.pdf", { type: "application/pdf" })]);
    assert.equal((await C.launch(s.ws, sentId, null)).done, "Campaign is sending.");
    await drain();
    assert.equal(await status(sentId), "completed");

    const list = clean(await s.b.go("/campaigns"));
    assert.match(list, new RegExp(`class="btn outline small" href="/campaigns/${draftId}">[\\s\\S]*?Edit</a>`), "a draft opens to edit");
    assert.match(clean(await s.b.go(`/campaigns/${sentId}`)), />Send again</);
    assert.doesNotMatch(list, new RegExp(`/campaigns/${sentId}"`), "a sent email leaves the list, and is sent again from its own page");
    const res = await s.b.submit(`/campaigns/${sentId}`, {}, { pick: [`value="${sentId}"`, "Send again"] });
    const copyId = res.location?.match(/^\/campaigns\/([0-9a-f-]{36})\?done=/)?.[1];
    assert.ok(copyId, `opens the copy: ${res.location}`);
    const [copy] = await q("select status, subject, body, list_id from campaigns where id = $1", [copyId]);
    assert.deepEqual(copy, { status: "draft", subject: "Sent one", body: "Hello again", list_id: s.listId }, "a new draft; nothing is sent yet");
    assert.deepEqual((await q("select account_id from campaign_accounts where campaign_id = $1", [copyId])).map((r) => r.account_id), s.accountIds);
    assert.deepEqual((await q("select filename from campaign_files where campaign_id = $1", [copyId])).map((r) => r.filename), ["rates.pdf"]);
    assert.equal((await q("select count(*)::int n from campaign_recipients where campaign_id = $1", [copyId]))[0].n, 0);
    assert.match(decodeURIComponent(res.location), /This is a copy as a new draft/);
    // Another workspace can't copy it.
    const other = await setup({ people: ["z@x12.test"], limits: [] });
    assert.match((await C.copyCampaign(other.ws, sentId)).error, /no longer exists/);

    // A draft can be deleted from the list, after asking.
    assert.match(list, new RegExp(`value="${draftId}"/><button class="btn outline danger small">Delete</button>`), "drafts have a Delete button");
    const gone = await s.b.submit("/campaigns", {}, { pick: [`value="${draftId}"`, ">Delete<"] });
    assert.match(decodeURIComponent(gone.location ?? ""), /Campaign deleted/);
    assert.equal((await q("select count(*)::int n from campaigns where id = $1", [draftId]))[0].n, 0);
  });

  test("pause, resume and cancel", async () => {
    const s = await setup({ people: ["p1@x6.test", "p2@x6.test"] });
    const id = await launch(s);
    assert.equal((await C.changeStatus(s.ws, id, "pause")).done, "Campaign paused.");
    await drain(2);
    assert.equal(to("p1@x6.test").length + to("p2@x6.test").length, 0, "a paused campaign sends nothing");
    assert.match((await C.changeStatus(s.ws, id, "pause")).error, /status changed/);
    await C.changeStatus(s.ws, id, "resume");
    await drain(2);
    assert.equal(to("p1@x6.test").length + to("p2@x6.test").length, 2);

    const s2 = await setup({ people: ["q1@x6.test", "q2@x6.test"] });
    const id2 = await launch(s2);
    await C.changeStatus(s2.ws, id2, "cancel");
    await drain(2);
    assert.equal(to("q1@x6.test").length + to("q2@x6.test").length, 0);
    assert.equal(await status(id2), "cancelled");

    const later = await C.saveDraft(s2.ws, null, draft(s2));
    assert.equal((await C.launch(s2.ws, later.id, new Date(Date.now() + 3_600_000).toISOString())).done, "Campaign scheduled.");
    await drain(1);
    assert.equal(await status(later.id), "scheduled", "waits for its time");
    await q("update campaigns set scheduled_at = now() where id = $1", [later.id]);
    await drain(2);
    assert.equal(await status(later.id), "completed");
  });

  test("while one ID is still sending, another ID can send to the next people at the same time", async () => {
    const people = ["s1@x7.test", "s2@x7.test", "s3@x7.test", "s4@x7.test", "s5@x7.test", "s6@x7.test"];
    const s = await setup({ people, limits: [3, 3] });
    const first = await launch(s, { accountIds: [s.accountIds[0]] });
    const second = await launch(s, { accountIds: [s.accountIds[1]], name: "Second" });
    const who = async (id) => (await q("select email from campaign_recipients where campaign_id = $1 order by email", [id])).map((r) => r.email);
    assert.deepEqual(await who(first), ["s1@x7.test", "s2@x7.test", "s3@x7.test"]);
    assert.deepEqual(await who(second), ["s4@x7.test", "s5@x7.test", "s6@x7.test"], "people already queued are never picked again");
    const statuses = async () => (await q("select status from campaign_recipients where campaign_id = any($1::uuid[])", [[first, second]])).map((r) => r.status);
    assert.deepEqual(await statuses(), Array(6).fill("pending"), "waiting until sent");
    await drain(4);
    assert.equal(new Set(people.flatMap(to).map((m) => m.to)).size, 6);
    assert.equal(people.flatMap(to).length, 6, "nobody got two emails");
    assert.deepEqual(await statuses(), Array(6).fill("sent"), "everyone was sent");
  });

  test("emails go top to bottom, in the order of the file", async () => {
    const people = ["zed@x10.test", "amy@x10.test", "bounce9@x10.test", "mia@x10.test", "bob@x10.test"];
    const s = await setup({ people, limits: [3] });
    const id = await launch(s);
    await drain(5);
    const order = (await q("select email from campaign_recipients where campaign_id = $1 order by sent_at nulls last, email", [id])).map((r) => r.email);
    assert.deepEqual(order.slice(0, 3), ["zed@x10.test", "amy@x10.test", "bounce9@x10.test"], "the first three, top to bottom");
    const rows = Object.fromEntries((await q("select email, status, bounced_at from campaign_recipients where campaign_id = $1", [id])).map((r) => [r.email, r]));
    assert.equal(rows["zed@x10.test"].status, "sent");
    assert.ok(rows["bounce9@x10.test"].bounced_at, "bounced");
    assert.equal(rows["mia@x10.test"], undefined, "past the ID's limit, so not in this email");
  });

  test("people pasted from Excel get the email top to bottom, from one email ID, up to 100 at a time", async () => {
    const s = await setup({ people: ["listed@p0.test"], limits: [50, 50] });
    const sheet = "Email\tName\tCompany\nzoe@p1.test\tZoe Khan\tKhan Traders\n\nAMY@p1.test\tAmy\t\nnot an email\nzoe@p1.test\tZoe again\tX\n<bob@p1.test>\t\tBob Co";
    const saved = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: sheet, accountIds: s.accountIds }));
    assert.deepEqual((await q("select account_id from campaign_accounts where campaign_id = $1", [saved.id])).map((r) => r.account_id), [s.accountIds[0]], "only one email ID is kept");
    assert.equal((await C.launch(s.ws, saved.id, null)).done, "Campaign is sending.");
    await drain(4);
    const rows = await q("select email, first_name, last_name, company, account_id from campaign_recipients where campaign_id = $1 order by sent_at", [saved.id]);
    assert.deepEqual(rows.map((r) => [r.email, r.first_name, r.last_name, r.company]), [["zoe@p1.test", "Zoe", "Khan", "Khan Traders"], ["amy@p1.test", "Amy", "", ""], ["bob@p1.test", "", "", "Bob Co"]], "in pasted order, names from the headings, repeats left out");
    assert.ok(rows.every((r) => r.account_id === s.accountIds[0]));
    assert.equal(to("zoe@p1.test")[0].subject, "Hello Zoe");
    assert.match(to("bob@p1.test")[0].text, /for Bob Co\./);
    assert.deepEqual((await q("select email from contacts where workspace_id = $1", [s.ws])).map((r) => r.email), ["listed@p0.test"], "nothing pasted is saved to Contacts");

    // Pasting them again the same day with one new person: only the new one gets it.
    const again = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: "zoe@p1.test\nnew@p1.test", accountIds: [s.accountIds[1]] }));
    assert.match((await C.launch(s.ws, again.id, null)).done, /sending to 1 person\. 1 was skipped/);
    await drain(2);
    assert.equal(to("zoe@p1.test").length, 1, "nobody gets it twice");
    assert.equal(to("new@p1.test").length, 1);
    const repeat = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: "zoe@p1.test", accountIds: [s.accountIds[1]] }));
    assert.match((await C.launch(s.ws, repeat.id, null)).error, /already been emailed today/);
    // The next day the same person can be emailed again.
    await q("update campaign_recipients set sent_at = sent_at - interval '1 day' where workspace_id = $1", [s.ws]);
    assert.equal((await C.launch(s.ws, repeat.id, null)).done, "Campaign is sending.");
    await drain(2);
    assert.equal(to("zoe@p1.test").length, 2, "emailed again the next day");

    // More than 100 is refused until some are removed; so is more than the ID can still send today.
    const many = Array.from({ length: 101 }, (_, i) => `m${i}@p2.test`).join("\n");
    const big = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: many, accountIds: [s.accountIds[1]] }));
    assert.match((await C.launch(s.ws, big.id, null)).error, /up to 100 people at a time\. Remove 1 email addresses/);
    const sixty = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: many.split("\n").slice(0, 60).join("\n"), accountIds: [s.accountIds[1]] }));
    assert.match((await C.launch(s.ws, sixty.id, null)).error, /can send 48 more emails today, and you pasted 60 people\. Remove 12/);
    assert.equal(to("m0@p2.test").length, 0, "nothing was sent");
    const none = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: "", accountIds: [s.accountIds[1]] }));
    assert.match((await C.launch(s.ws, none.id, null)).error, /Paste the email addresses to send to/);
  });

  test("several addresses typed on one line each get the email", async () => {
    const s = await setup({ people: ["listed@p3.test"] });
    const typed = "one@p3.test, two@p3.test three@p3.test;four@p3.test\nfive@p3.test, ONE@p3.test";
    const saved = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: typed, accountIds: s.accountIds }));
    assert.equal((await C.launch(s.ws, saved.id, null)).done, "Campaign is sending.");
    await drain(5);
    assert.deepEqual((await q("select email from campaign_recipients where campaign_id = $1 order by position", [saved.id])).map((r) => r.email),
      ["one@p3.test", "two@p3.test", "three@p3.test", "four@p3.test", "five@p3.test"], "every address, in order, repeats left out");
    for (const who of ["one", "two", "three", "four", "five"]) assert.equal(to(`${who}@p3.test`).length, 1, `${who} got it once`);

    // However the list was copied, every address is found, clean.
    const { parsePasted } = await import("../src/campaigns/paste.ts");
    const emails = (text) => parsePasted(text).people.map((p) => p.email);
    const four = ["a@x.test", "b@x.test", "c@x.test", "d@x.test"];
    for (const [how, text] of [
      ["new lines", "a@x.test\nb@x.test\nc@x.test\nd@x.test"], ["Windows lines", "a@x.test\r\nb@x.test\r\nc@x.test\r\nd@x.test\r\n"],
      ["spaces", "a@x.test  b@x.test c@x.test\td@x.test"], ["invisible characters from WhatsApp or the web", "\ufeffa@x.test\u200b\n\u200eb@x.test\u00a0c@x.test\u2028d@x.test"],
      ["names and mailto", "Asha <a@x.test>\nmailto:b@x.test\n\"Bob\" <c@x.test>, d@x.test."], ["wide commas", "a@x.test，b@x.test；c@x.test d@x.test"],
      ["blank lines", "\n\na@x.test\n\n\nb@x.test\n c@x.test \n\nd@x.test\n"],
    ]) assert.deepEqual(emails(text), four, how);
  });

  test("the admin's System settings: pause all sending, people per email, the gap, and several IDs at once", async () => {
    const Y = await import("../src/system.ts");
    const s = await setup({ people: ["listed@sys0.test"], limits: [50, 50, 50] });
    const base = { ...Y.SYSTEM_DEFAULTS, sendGapSeconds: 0 };
    try {
      // Paused: nothing goes out, and it all goes once sending is back on.
      await Y.saveSystemSettings({ ...base, sendingPaused: true });
      const paused = await launch(s, { listId: "", toText: "w1@sys.test\nw2@sys.test", accountIds: [s.accountIds[0]] });
      await drain(2);
      assert.equal(to("w1@sys.test").length + to("w2@sys.test").length, 0, "nothing sent while paused");
      await Y.saveSystemSettings(base);
      await drain(3);
      assert.equal(to("w1@sys.test").length + to("w2@sys.test").length, 2);
      assert.equal(await status(paused), "completed");

      // People per email follows the setting.
      await Y.saveSystemSettings({ ...base, maxPaste: 2 });
      const three = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: "a@sys.test\nb@sys.test\nc@sys.test", accountIds: [s.accountIds[1]] }));
      assert.match((await C.launch(s.ws, three.id, null)).error, /up to 2 people at a time\. Remove 1/);

      // The gap is what each ID waits after an email.
      await Y.saveSystemSettings({ ...base, sendGapSeconds: 45 });
      await launch(s, { listId: "", toText: "g1@sys.test", accountIds: [s.accountIds[1]] });
      await W.tick();
      const [{ wait }] = await q("select extract(epoch from next_send_at - now())::int as wait from sending_accounts where id = $1", [s.accountIds[1]]);
      assert.ok(wait > 40 && wait <= 45, `waits about 45 seconds, got ${wait}`);

      // Several IDs send at the same time, each its own people, nobody twice.
      await Y.saveSystemSettings({ ...base, sendLanes: 3, sendGapSeconds: 30 });
      await q("update sending_accounts set next_send_at = null where workspace_id = $1", [s.ws]);
      const ids = [];
      for (const [i, id] of s.accountIds.entries()) ids.push(await launch(s, { listId: "", toText: [1, 2].map((n) => `p${i}${n}@sys.test`).join("\n"), accountIds: [id] }));
      assert.equal(await W.sendSome(3, 3), 3, "three emails in one go, one from each ID");
      const firsts = await q("select account_id from campaign_recipients where campaign_id = any($1::uuid[]) and status = 'sent'", [ids]);
      assert.equal(new Set(firsts.map((r) => r.account_id)).size, 3, "each from a different ID");
      await q("update sending_accounts set next_send_at = null where workspace_id = $1", [s.ws]);
      await drain(1);
      assert.equal((await q("select count(*)::int n from campaign_recipients where campaign_id = any($1::uuid[]) and status = 'sent'", [ids]))[0].n, 6);

      // "One email a day per person" off (testing): the same address can get the email again the same day.
      await Y.saveSystemSettings({ ...base, oncePerDay: "" });
      assert.equal((await Y.systemSettings()).oncePerDay, false);
      await q("update sending_accounts set next_send_at = null where workspace_id = $1", [s.ws]);
      for (let i = 0; i < 2; i++) {
        await launch(s, { listId: "", toText: "same@sys.test", accountIds: [s.accountIds[2]] });
        await q("update sending_accounts set next_send_at = null where workspace_id = $1", [s.ws]);
        await drain(1);
      }
      assert.equal(to("same@sys.test").length, 2, "emailed twice in one day while the rule is off");
      // Back on: the third one the same day is refused.
      await Y.saveSystemSettings({ ...base, oncePerDay: "on" });
      const third = await C.saveDraft(s.ws, null, draft(s, { listId: "", toText: "same@sys.test", accountIds: [s.accountIds[2]] }));
      assert.match((await C.launch(s.ws, third.id, null)).error, /already been emailed today/);
    } finally {
      await q("delete from app_settings");
      await Y.systemSettings({ fresh: true });
    }
  });

  test("one workspace can never see or touch another's campaigns", async () => {
    const a = await setup({ people: ["a1@x8.test"] });
    const b = await setup({ people: ["b1@x8.test"] });
    const draftA = await C.saveDraft(a.ws, null, draft(a, { name: "Secret plan" }));
    assert.equal(await C.getCampaign(b.ws, draftA.id), null);
    assert.match((await C.saveDraft(b.ws, draftA.id, draft(b))).error, /no longer exists|can’t be changed/);
    assert.match((await C.launch(b.ws, draftA.id, null)).error, /no longer exists/);
    assert.match((await C.changeStatus(b.ws, draftA.id, "cancel")).error, /status changed|no longer exists/);
    assert.equal(await C.deleteCampaign(b.ws, draftA.id), false);
    assert.doesNotMatch((await b.b.go("/campaigns")).text, /Secret plan/);
    assert.doesNotMatch((await b.b.go(`/campaigns/${draftA.id}`)).text, /Secret plan/);
    // B can't point its own campaign at A's list or email IDs.
    const sneaky = await C.saveDraft(b.ws, null, draft(b, { listId: a.listId, accountIds: a.accountIds }));
    const [row] = await q("select list_id from campaigns where id = $1", [sneaky.id]);
    assert.equal(row.list_id, null);
    assert.deepEqual(await q("select * from campaign_accounts where campaign_id = $1", [sneaky.id]), []);
    assert.equal((await q("select name from campaigns where id = $1", [draftA.id]))[0].name, "Secret plan");
  });
});
