// End-to-end tests for the inbox. A Hoodiecrow IMAP server plays the mailbox (with a Spam folder like Gmail's),
// and the local test SMTP server receives what MailVayu sends.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { stack } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const hoodiecrow = require("hoodiecrow-imap");
const { ImapFlow } = require("imapflow");

const SMTP = 1031;
const t = stack({ name: "mailvanta_test_inbox", port: 3104, smtpPort: SMTP, webPort: 8031 });
let C, W, I, K;

before(async () => {
  Object.assign(process.env, { DATABASE_URL: t.env.DATABASE_URL, APP_URL: t.BASE, SEND_INTERVAL_SECONDS: "0", ALLOW_REAL_EMAIL: "false" });
  C = await import("../src/campaigns/index.ts");
  W = await import("../src/sending/worker.ts");
  I = await import("../src/inbox/index.ts");
  K = await import("../src/contacts/index.ts");
});
// Test mail servers are closed at the end even when a test fails half way, so the run can finish.
const servers = new Set();
after(async () => {
  for (const server of servers) await new Promise((r) => server.close(() => r()));
  await globalThis.mailvantaPool?.end();
});

const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const clean = (res) => res.text.replace(/<!-- -->/g, "");
let n = 0;

/** A fresh IMAP server with an INBOX and a Spam folder, and one user. */
async function mailbox(user, password = "pw", { trash = false } = {}) {
  const folders = { Spam: { "special-use": "\\Junk", messages: [] }, ...(trash && { Trash: { "special-use": "\\Trash", messages: [] }, Archive: { "special-use": "\\Archive", messages: [] } }) };
  const server = hoodiecrow({ plugins: ["SPECIAL-USE", "MOVE", "UIDPLUS"], users: { [user]: { password } }, storage: { INBOX: { messages: [] }, "": { separator: "/", folders } } });
  await new Promise((r) => server.listen(0, r));
  servers.add(server);
  const port = server.server.address().port;
  const client = async () => { const c = new ImapFlow({ host: "127.0.0.1", port, secure: false, auth: { user, pass: password }, logger: false }); c.on("error", () => {}); await c.connect(); return c; };
  const deliver = async (folder, raw) => { const c = await client(); await c.append(folder, raw.replace(/\r?\n/g, "\r\n")); await c.logout(); };
  const count = async (folder) => { const c = await client(); const s = await c.status(folder, { messages: true }); await c.logout(); return s.messages; };
  return { port, deliver, count, close: () => new Promise((r) => { servers.delete(server); server.close(() => r()); }) };
}

async function setup(people, opts = {}) {
  const u = await t.loggedIn();
  const [{ workspace_id: ws }] = await q("select workspace_id from members m join users u on u.id = m.user_id where u.email = $1", [u.email]);
  await u.b.submit("/settings", { name: "Acme", postalAddress: "Acme Pvt Ltd, 12 MG Road, Bengaluru 560001" });
  const csv = ["email,first name", ...people.map(([e, f]) => `${e},${f}`)].join("\n");
  await K.importContacts(ws, new File([csv], "p.csv", { type: "text/csv" }), { newList: "Leads" });
  const [{ id: listId }] = await q("select id from lists where workspace_id = $1", [ws]);
  const email = `sales${++n}@acme.test`;
  const box = await mailbox(email, "pw", opts);
  const res = await u.b.submit("/accounts/new", { provider: "custom", inUse: "yes", email, fromName: "Rahul", password: "pw", dailyLimit: "50", smtpHost: "localhost", smtpPort: String(SMTP), smtpSecurity: "none", imapHost: "localhost", imapPort: String(box.port), imapSecurity: "none" });
  assert.equal(res.status, 303, "connected with IMAP: " + clean(res).match(/notice bad[^>]*>([^<]*)/)?.[1]);
  const [account] = await q("select * from sending_accounts where workspace_id = $1", [ws]);
  return { ...u, ws, listId, email, box, accountId: account.id };
}
const account = async (id) => (await q("select * from sending_accounts where id = $1", [id]).then((r) => r[0]));
const sync = async (s) => I.syncAccount((await I_raw(s.accountId)));
const I_raw = async (id) => { const { db } = await import("../src/db/index.ts"); const { sendingAccounts } = await import("../src/db/schema.ts"); const { eq } = await import("drizzle-orm"); return (await db.select().from(sendingAccounts).where(eq(sendingAccounts.id, id)))[0]; };

describe("inbox", { concurrency: 1 }, () => {
  test("replies, bounces and spam are read and linked to the campaign", async () => {
    const s = await setup([["asha@lead.test", "Asha"], ["bilal@lead.test", "Bilal"], ["gone@lead.test", "Gone"], ["sam@lead.test", "Sam"]]);
    const saved = await C.saveDraft(s.ws, null, { name: "Offer", listId: s.listId, accountIds: [s.accountId], subject: "Quick idea", heading: "", body: "Hi {{first_name}}", buttonText: "", buttonUrl: "", trackOpens: false, trackClicks: false });
    await C.launch(s.ws, saved.id, null);
    await W.tick();
    const ids = Object.fromEntries((await q("select email, message_id from campaign_recipients where campaign_id = $1", [saved.id])).map((r) => [r.email, r.message_id]));
    assert.match(ids["asha@lead.test"], /^<[0-9a-f-]{36}@acme\.test>$/);

    await s.box.deliver("INBOX", `From: Asha Rao <asha@lead.test>\nTo: ${s.email}\nSubject: Re: Quick idea\nMessage-ID: <r1@lead.test>\nIn-Reply-To: ${ids["asha@lead.test"]}\nReferences: ${ids["asha@lead.test"]}\nDate: ${new Date().toUTCString()}\n\nYes, send me examples.`);
    await s.box.deliver("INBOX", `From: News <news@shop.test>\nTo: ${s.email}\nSubject: Big sale\nMessage-ID: <n1@shop.test>\nContent-Type: text/html\nDate: ${new Date().toUTCString()}\n\n<h1>Sale</h1><script>alert(1)</script><img src="https://tracker.test/p.gif">`);
    await s.box.deliver("INBOX", `From: Sam <sam@lead.test>\nTo: ${s.email}\nSubject: Re: Quick idea\nMessage-ID: <s1@lead.test>\nIn-Reply-To: ${ids["sam@lead.test"]}\nReferences: ${ids["sam@lead.test"]}\nDate: ${new Date().toUTCString()}\n\nStop please.\n\nOn Mon, 1 Jan 2026 at 10:00, Me wrote:\n> Hi Sam`);
    await s.box.deliver("Spam", `From: Bilal <bilal@lead.test>\nTo: ${s.email}\nSubject: Re: Quick idea\nMessage-ID: <b1@lead.test>\nReferences: ${ids["bilal@lead.test"]}\nDate: ${new Date().toUTCString()}\n\nCall me tomorrow.`);
    await s.box.deliver("INBOX", `From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>\nTo: ${s.email}\nSubject: Delivery Status Notification (Failure)\nMessage-ID: <d1@google.test>\nContent-Type: multipart/report; report-type=delivery-status; boundary=XX\nDate: ${new Date().toUTCString()}\n\n--XX\nContent-Type: text/plain\n\nAddress not found\n--XX\nContent-Type: text/rfc822-headers\n\nMessage-ID: ${ids["gone@lead.test"]}\nTo: gone@lead.test\n--XX--`);
    // A "delayed" notice is only a warning: the address still works.
    await s.box.deliver("INBOX", `From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>\nTo: ${s.email}\nSubject: Delivery Status Notification (Delay)\nMessage-ID: <d2@google.test>\nContent-Type: multipart/report; report-type=delivery-status; boundary=YY\nDate: ${new Date().toUTCString()}\n\n--YY\nContent-Type: text/plain\n\nThere was a temporary problem delivering your message. Gmail will retry for 46 more hours.\n--YY\nContent-Type: message/delivery-status\n\nFinal-Recipient: rfc822; bilal@lead.test\nAction: delayed\nStatus: 4.4.1\n--YY\nContent-Type: text/rfc822-headers\n\nMessage-ID: ${ids["bilal@lead.test"]}\nTo: bilal@lead.test\n--YY--`);

    assert.equal(await sync(s), 6);
    assert.equal(await sync(s), 0, "a second read adds nothing");
    const r = Object.fromEntries((await q("select email, replied_at, bounced_at from campaign_recipients where campaign_id = $1", [saved.id])).map((x) => [x.email, x]));
    assert.ok(r["asha@lead.test"].replied_at, "reply linked to the campaign email");
    assert.ok(r["bilal@lead.test"].replied_at, "a reply in spam still counts");
    assert.ok(r["gone@lead.test"].bounced_at, "bounce found from the report");
    assert.deepEqual(await q("select reason from suppressions where workspace_id = $1 and email = 'gone@lead.test'", [s.ws]), [{ reason: "bounced" }]);
    // Every email says "just reply stop": Sam did, so he is unsubscribed; Asha's ordinary reply changes nothing.
    assert.deepEqual(await q("select reason from suppressions where workspace_id = $1 and email = 'sam@lead.test'", [s.ws]), [{ reason: "unsubscribed" }]);
    assert.deepEqual(await q("select email from suppressions where workspace_id = $1 and email = 'asha@lead.test'", [s.ws]), []);
    assert.deepEqual(await q("select email from suppressions where workspace_id = $1 and email = 'bilal@lead.test'", [s.ws]), []);
    const R = await import("../src/sending/render.ts");
    for (const yes of ["stop", "STOP!", "Please unsubscribe me", "remove me from your list", "Not interested, thanks", "No", "no thanks\n\nOn Mon, Me wrote:\n> hello"]) assert.equal(R.asksToStop(yes), true, yes);
    for (const no of ["Yes, send me examples.", "Can we talk tomorrow? I don't want to stop the project but need details on pricing for our whole team first", "No problem, call me at 5", ""]) assert.equal(R.asksToStop(no), false, no);
    assert.equal(r["bilal@lead.test"].bounced_at, null, "a delayed notice isn't a bounce");
    assert.deepEqual(await q("select email from suppressions where workspace_id = $1 and email = 'bilal@lead.test'", [s.ws]), []);
    const P = I.isPermanentBounce;
    assert.equal(P("Action: failed\nStatus: 5.1.1"), true);
    assert.equal(P("Action: delayed\nStatus: 4.4.1"), false);
    assert.equal(P("Action: failed\nStatus: 5.2.2\nThe recipient's mailbox is full"), false, "a full mailbox can empty again");
    assert.equal(P("550 5.1.1 The email account that you tried to reach does not exist."), true);
    assert.equal(P("Message temporarily deferred"), false);
    assert.equal((await C.getCampaign(s.ws, saved.id)).stats.replied, 3);

    // Sent: every campaign email is listed with what happened, and opens as the person saw it.
    const sentList = clean(await s.b.go("/sent"));
    for (const who of ["asha@lead.test", "bilal@lead.test", "gone@lead.test"]) assert.match(sentList, new RegExp(who.replace(".", "\\.")));
    assert.match(sentList, /Campaign: Offer/);
    assert.match(sentList, /asha@lead\.test[\s\S]*?Replied/);
    assert.match(sentList, /gone@lead\.test[\s\S]*?Bounced/);
    const ashaId = (await q("select id from campaign_recipients where email = 'asha@lead.test'"))[0].id;
    const detail = clean(await s.b.go(`/sent/campaign/${ashaId}`));
    assert.match(detail, /Quick idea/);
    assert.match(detail, /Hi Asha/, "the email as Asha got it");
    assert.doesNotMatch(detail, /\/api\/t\/o\//, "viewing it here doesn't count as an open");
    assert.doesNotMatch(detail, /\/u\/[0-9a-f-]{36}\./, "and doesn't carry a live unsubscribe link");
    assert.match(detail, /Replied/);
    const stranger = await t.loggedIn();
    assert.doesNotMatch(clean(await stranger.b.go(`/sent/campaign/${ashaId}`)), /Quick idea|asha@lead/);
    assert.doesNotMatch(clean(await stranger.b.go("/sent")), /asha@lead/);

    const page = clean(await s.b.go("/inbox"));
    assert.match(page, /Asha Rao/);
    assert.match(page, /Big sale/);
    assert.doesNotMatch(page, /Delivery Status Notification/, "bounce reports aren't listed as conversations");
    assert.doesNotMatch(page, /Call me tomorrow/, "spam is kept apart");
    assert.match(page, /aria-label="3 unread"/, "Asha, Sam and the newsletter");
    assert.match(clean(await s.b.go("/inbox?f=spam")), /Call me tomorrow/);
    assert.match(clean(await s.b.go("/inbox?f=replies")), /Asha Rao/);
    assert.doesNotMatch(clean(await s.b.go("/inbox?f=replies")), /Big sale/);

    // Received HTML is shown sandboxed with scripts and remote images blocked.
    const news = clean(await s.b.go(`/inbox?c=${s.accountId}:news@shop.test`));
    assert.match(news, /sandbox="allow-popups allow-popups-to-escape-sandbox"/);
    assert.match(news, /default-src &#x27;none&#x27;; img-src data:;/);

    // Reading a conversation marks it read; replying stays in the thread.
    const key = `${s.accountId}:asha@lead.test`;
    // The thread shows the campaign email above the reply, like Gmail.
    assert.match(clean(await s.b.go(`/inbox?c=${key}`)), /Hi Asha[\s\S]*Yes, send me examples\./);
    await s.b.go(`/inbox?c=${s.accountId}:sam@lead.test`);
    assert.doesNotMatch(clean(await s.b.go("/inbox")), /aria-label="\d+ unread"/, "every opened conversation is read now");
    const sent = await s.b.submit(`/inbox?c=${key}`, { body: "Great, here they are." });
    assert.match(clean(sent), /Reply sent\./);
    const out = await t.until(() => t.inbox().messages.find((m) => m.to === "asha@lead.test" && m.subject === "Re: Quick idea" && m.text?.includes("here they are")), "reply");
    assert.equal(out.inReplyTo, "<r1@lead.test>");
    assert.match(clean(await s.b.go(`/inbox?c=${key}`)), /You \(sales\d+@acme\.test\)[\s\S]*Great, here they are\./);

    // Lead status, and the filter for it.
    await s.b.submit(`/inbox?c=${key}`, {}, { pick: 'value="interested"' });
    assert.deepEqual(await q("select status from leads where workspace_id = $1", [s.ws]), [{ status: "interested" }]);
    const interested = clean(await s.b.go("/inbox?f=interested"));
    assert.match(interested, /Asha Rao/);
    assert.doesNotMatch(interested, /Big sale/);

    // Not spam moves the message on the mail server and into the inbox here.
    const spamKey = `${s.accountId}:bilal@lead.test`;
    const moved = await s.b.submit(`/inbox?c=${spamKey}&f=spam`, {}, { pick: ">Not spam<" });
    assert.match(decodeURIComponent(moved.location ?? ""), /Moved to the inbox/);
    assert.equal(await s.box.count("Spam"), 0);
    assert.equal(await s.box.count("INBOX"), 6, "two replies, newsletter, two delivery notices and the moved message");
    assert.deepEqual(await q("select folder from inbox_messages where counterpart = 'bilal@lead.test'"), [{ folder: "inbox" }]);

    // New mail later is picked up.
    await s.box.deliver("INBOX", `From: Asha Rao <asha@lead.test>\nTo: ${s.email}\nSubject: Re: Quick idea\nMessage-ID: <r2@lead.test>\nIn-Reply-To: <reply@x>\nDate: ${new Date().toUTCString()}\n\nThanks!`);
    assert.equal(await sync(s), 1);
    await s.box.close();
  });

  test("new emails, attachments, and read state on the mail server", async () => {
    const s = await setup([["c1@lead.test", "C"]]);
    const boundary = "B0UND";
    await s.box.deliver("INBOX", `From: Kiran <kiran@client.test>\nTo: ${s.email}\nSubject: Our brief\nMessage-ID: <k1@client.test>\nDate: ${new Date().toUTCString()}\nContent-Type: multipart/mixed; boundary=${boundary}\n\n--${boundary}\nContent-Type: text/plain\n\nBrief attached.\n--${boundary}\nContent-Type: application/pdf\nContent-Disposition: attachment; filename="brief.pdf"\nContent-Transfer-Encoding: base64\n\n${Buffer.from("%PDF-1.4 fake pdf").toString("base64")}\n--${boundary}--`);
    await sync(s);
    const key = `${s.accountId}:kiran@client.test`;
    const page = clean(await s.b.go(`/inbox?c=${key}`));
    const href = page.match(/href="(\/api\/inbox\/attachment\/[0-9a-f-]{36}\/0)"/)?.[1];
    assert.ok(href, "attachment listed");
    assert.match(page, /brief\.pdf/);
    const file = await fetch(t.BASE + href, { headers: { cookie: [...s.b.jar].map((c) => c.join("=")).join("; ") } });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "application/octet-stream");
    assert.match(file.headers.get("content-disposition"), /attachment; filename="brief\.pdf"/);
    assert.equal(await file.text(), "%PDF-1.4 fake pdf");
    assert.equal((await fetch(t.BASE + href)).status, 401, "needs a login");
    const other = await t.loggedIn();
    assert.equal((await fetch(t.BASE + href, { headers: { cookie: [...other.b.jar].map((c) => c.join("=")).join("; ") } })).status, 404, "other workspaces can't download it");

    // Opening the conversation marks it read on the mail server too.
    const { ImapFlow } = require("imapflow");
    const seen = await t.until(async () => {
      const c = new ImapFlow({ host: "127.0.0.1", port: s.box.port, secure: false, auth: { user: s.email, pass: "pw" }, logger: false }); c.on("error", () => {});
      await c.connect(); const lock = await c.getMailboxLock("INBOX");
      let flagged = false; for await (const m of c.fetch("1:*", { flags: true })) flagged ||= m.flags.has("\\Seen");
      lock.release(); await c.logout(); return flagged;
    }, "seen flag");
    assert.ok(seen);

    // A new email from the inbox.
    const res = await s.b.submit("/inbox?new=1", { accountId: s.accountId, to: "fresh@prospect.test", subject: "Hello there", body: "A short note.", files: new File(["Rates: 299"], "rates.txt", { type: "text/plain" }) });
    assert.match(decodeURIComponent(res.location ?? ""), /Email sent/);
    const out = await t.until(() => t.inbox().messages.find((m) => m.to === "fresh@prospect.test"), "new email");
    assert.equal(out.subject, "Hello there");
    assert.deepEqual(out.attachments.map((a) => a.filename), ["rates.txt"], "with the attached file");
    // Several people, with Cc and Bcc, like Gmail.
    const group = await s.b.submit("/inbox?new=1", { accountId: s.accountId, to: "one@prospect.test, two@prospect.test", cc: "three@prospect.test", bcc: "four@prospect.test", subject: "Team intro", body: "Hello all." });
    assert.match(decodeURIComponent(group.location ?? ""), /Email sent/);
    const intro = await t.until(() => t.inbox().messages.find((m) => m.subject === "Team intro"), "group email");
    assert.deepEqual(intro.to.split(", ").sort(), ["four@prospect.test", "one@prospect.test", "three@prospect.test", "two@prospect.test"], "Bcc gets it too");
    assert.match(clean(await s.b.submit("/inbox?new=1", { accountId: s.accountId, to: "one@prospect.test, nope", subject: "x", body: "y" })), /nope isn’t a valid email address/);
    assert.match(clean(await s.b.go(decodeURIComponent(res.location).split("&done")[0])), /A short note\./);
    await q("insert into suppressions (workspace_id, email, reason) values ($1, 'gone@prospect.test', 'unsubscribed')", [s.ws]);
    assert.match(clean(await s.b.submit("/inbox?new=1", { accountId: s.accountId, to: "gone@prospect.test", subject: "x", body: "y" })), /unsubscribed or bounced/);
    await s.box.close();
  });

  test("All inboxes works like Gmail: 50 a page, tick to mark read, unread, archive or delete, and forward any email", async () => {
    const s = await setup([["c1@lead.test", "C"]], { trash: true });
    for (let i = 1; i <= 55; i++) {
      await s.box.deliver("INBOX", `From: Person ${i} <p${i}@many.test>\nTo: ${s.email}\nSubject: Hello ${i}\nMessage-ID: <m${i}@many.test>\nDate: ${new Date(Date.now() - i * 60_000).toUTCString()}\n\nNote number ${i}.`);
    }
    await sync(s);
    const done = (r) => new URL(r.location ?? "/", "http://x").searchParams.get("done") ?? "";
    const keysOn = (html) => [...html.matchAll(/name="key" value="([^"]+)"/g)].map((m) => m[1]);
    const first = clean(await s.b.go("/inbox"));
    assert.match(first, /1–50 of 55/);
    assert.match(first, /aria-label="Select all conversations on this page"/);
    const page1 = keysOn(first);
    assert.equal(page1.length, 50, "50 conversations a page, newest first");
    assert.equal(page1[0], `${s.accountId}:p1@many.test`);
    const second = clean(await s.b.go("/inbox?p=2"));
    assert.match(second, /51–55 of 55/);
    assert.deepEqual(keysOn(second), [51, 52, 53, 54, 55].map((i) => `${s.accountId}:p${i}@many.test`));

    // Tick all 50 on the first page and Delete: they go to Trash on the mail server and the next ones move up.
    const LIST = { pick: 'class="mail-list"' };
    const res = await s.b.submit("/inbox", { action: "trash", key: page1 }, LIST);
    assert.match(done(res), /50 conversations moved to trash/);
    assert.equal(await s.box.count("Trash"), 50);
    assert.equal(await s.box.count("INBOX"), 5);
    const after = clean(await s.b.go("/inbox"));
    assert.match(after, /1–5 of 5/);
    assert.equal(keysOn(after).length, 5);
    // A page left empty shows the last page that still has mail.
    assert.match(clean(await s.b.go("/inbox?p=2")), /1–5 of 5/);

    // Read, unread (one row's own button) and archive.
    const [k51, k52] = [51, 52].map((i) => `${s.accountId}:p${i}@many.test`);
    assert.match(done(await s.b.submit("/inbox", { action: "read", key: [k51, k52] }, LIST)), /2 conversations marked as read/);
    assert.deepEqual((await q("select bool_and(seen) as seen from inbox_messages where counterpart in ('p51@many.test', 'p52@many.test')"))[0], { seen: true });
    assert.match(done(await s.b.submit("/inbox", { one: `unread|${k51}` }, LIST)), /Conversation marked as unread/);
    assert.deepEqual(await q("select seen from inbox_messages where counterpart = 'p51@many.test'"), [{ seen: false }]);
    assert.match(clean(await s.b.go("/inbox?f=unread")), /Person 51/);
    assert.match(done(await s.b.submit("/inbox", { action: "archive", key: [k52] }, LIST)), /Conversation archived/);
    assert.equal(await s.box.count("Archive"), 1);
    assert.doesNotMatch(clean(await s.b.go("/inbox")), /Person 52/);
    assert.match(done(await s.b.submit("/inbox", { action: "trash" }, LIST)), /Choose at least one conversation/);

    // Forward from a conversation: Reply and Forward buttons, and the email goes with its attachment.
    const boundary = "FWDB";
    await s.box.deliver("INBOX", `From: Kiran <kiran@client.test>\nTo: ${s.email}\nSubject: Our brief\nMessage-ID: <k1@client.test>\nDate: ${new Date().toUTCString()}\nContent-Type: multipart/mixed; boundary=${boundary}\n\n--${boundary}\nContent-Type: text/plain\n\nBrief attached.\n--${boundary}\nContent-Type: application/pdf\nContent-Disposition: attachment; filename="brief.pdf"\nContent-Transfer-Encoding: base64\n\n${Buffer.from("%PDF-1.4 fake").toString("base64")}\n--${boundary}--`);
    await sync(s);
    const key = `${s.accountId}:kiran@client.test`;
    const convo = clean(await s.b.go(`/inbox?c=${key}`));
    assert.match(convo, /href="#reply"/);
    assert.match(convo, /href="#forward"/);
    assert.match(convo, />Forward</);
    const fwd = clean(await s.b.submit(`/inbox?c=${key}`, { to: "boss@acme.test, partner@acme.test", body: "Please have a look." }));
    assert.match(fwd, /Forwarded to 2 people/);
    const out = await t.until(() => t.inbox().messages.find((m) => m.subject === "Fwd: Our brief"), "the forwarded email");
    assert.deepEqual(out.attachments.map((a) => a.filename), ["brief.pdf"], "with the email's own attachment");
    assert.match(out.text, /Please have a look\.[\s\S]*Forwarded message[\s\S]*Brief attached\./);
    // Our own reply in the conversation can be forwarded too, from its text.
    assert.equal((await I.sendReply(s.ws, key, "Here is my answer.")).done, "Reply sent.");
    const [{ id: mine }] = await q("select id from inbox_messages where counterpart = 'kiran@client.test' and folder = 'sent' and subject = 'Re: Our brief'");
    const again = clean(await s.b.submit(`/inbox?c=${key}&fwd=${mine}`, { to: "pal@acme.test" }));
    assert.match(again, /Forwarded to pal@acme\.test/);
    const out2 = await t.until(() => t.inbox().messages.find((m) => m.subject === "Fwd: Re: Our brief"), "the forwarded reply");
    assert.match(out2.text, /Forwarded message[\s\S]*Here is my answer\./);

    // Mark as unread from the open conversation goes back to the list, so it stays unread.
    const unreadRes = await s.b.submit(`/inbox?c=${key}`, { action: "unread" }, { pick: 'name="list" value="1"' });
    assert.doesNotMatch(unreadRes.location ?? "", /[?&]c=/);
    assert.match(done(unreadRes), /Conversation marked as unread/);
    assert.match(clean(await s.b.go("/inbox?f=unread")), /Kiran/);
    // Delete from the conversation itself goes back to the list.
    const gone = await s.b.submit(`/inbox?c=${key}`, { action: "trash" }, { pick: 'name="list" value="1"' });
    assert.equal(new URL(gone.location, "http://x").pathname + new URL(gone.location, "http://x").search.replace(/\?done=.*/, ""), "/inbox");
    assert.match(done(gone), /Conversation moved to trash/);
    assert.match(clean(await s.b.go(`/inbox?c=${key}`)), /Conversation not found/);
    // Another workspace can't touch these conversations.
    const other = await setup([["z@lead.test", "Z"]]);
    assert.match((await (await import("../src/mailbox.ts")).conversationAction(other.ws, [k51], "trash")).error, /no longer exist/);
    assert.equal(await s.box.count("INBOX"), 4, "the 4 left: nothing of theirs was touched");
    await s.box.close(); await other.box.close();
  });

  test("a mailbox that can't be read is reported, not fatal", async () => {
    const s = await setup([["x@lead.test", "X"]]);
    await s.box.close();
    assert.equal(await sync(s), 0);
    assert.match((await account(s.accountId)).imap_error, /IMAP: couldn’t connect/);
    assert.match(clean(await s.b.go("/inbox")), /Couldn’t read sales\d+@acme\.test/);
  });

  test("one workspace can never read or act on another's mail", async () => {
    const a = await setup([["p@lead.test", "P"]]);
    await a.box.deliver("INBOX", `From: Priya <p@lead.test>\nTo: ${a.email}\nSubject: Private matter\nMessage-ID: <p1@lead.test>\nDate: ${new Date().toUTCString()}\n\nSecret text.`);
    await sync(a);
    const b = await setup([["q@lead.test", "Q"]]);
    const keyA = `${a.accountId}:p@lead.test`;
    const view = clean(await b.b.go(`/inbox?c=${keyA}`));
    assert.doesNotMatch(view, /Secret text|Private matter/);
    assert.match(view, /Conversation not found/);
    assert.match((await I.sendReply(b.ws, keyA, "hi")).error, /no longer exists/);
    assert.equal(await I.setLead(b.ws, "p@lead.test", "interested"), false);
    const [{ id: msgA }] = await q("select id from inbox_messages where workspace_id = $1", [a.ws]);
    assert.match((await I.notSpam(b.ws, msgA)).error, /no longer in spam|no longer exists/);
    assert.equal((await I.listConversations(b.ws, {})).rows.length, 0);
    await a.box.close(); await b.box.close();
  });
});
