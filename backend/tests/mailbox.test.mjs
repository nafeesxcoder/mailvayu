// End-to-end tests for Mailboxes: each email ID's own mailbox, read live over IMAP. Hoodiecrow plays two mail
// servers, one like Outlook or Yahoo (Sent, Drafts, Archive, Spam, Trash and a folder of the user's own) and one like
// Gmail ([Gmail]/All Mail, Important, Starred … and the X-GM-EXT-1 extension). The stack's SMTP inbox gets replies.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, describe, test } from "node:test";
import { stack } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const hoodiecrow = require("hoodiecrow-imap");
const { ImapFlow } = require("imapflow");

const SMTP = 1037;
const t = stack({ name: "mailvanta_test_mailbox", port: 3111, smtpPort: SMTP, webPort: 8037 });
const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const servers = [];
after(async () => { for (const s of servers) await new Promise((r) => s.close(r)); await globalThis.mailvantaPool?.end(); });
const clean = (res) => res.text.replace(/<!-- -->/g, "");
const done = (res) => decodeURIComponent(new URL(res.location ?? "/", t.BASE).searchParams.get("done") ?? "");
const problem = (res) => decodeURIComponent(new URL(res.location ?? "/", t.BASE).searchParams.get("problem") ?? "");
let n = 0;

const PLAIN = {
  INBOX: { messages: [] },
  "": { separator: "/", folders: {
    Sent: { "special-use": "\\Sent", messages: [] }, Drafts: { "special-use": "\\Drafts", messages: [] },
    Archive: { "special-use": "\\Archive", messages: [] }, Spam: { "special-use": "\\Junk", messages: [] },
    Trash: { "special-use": "\\Trash", messages: [] }, Clients: { messages: [] },
  } },
};
const GMAIL = {
  INBOX: { messages: [] },
  "": { separator: "/", folders: {
    "[Gmail]": { flags: ["\\Noselect"], folders: {
      "All Mail": { "special-use": "\\All", messages: [] }, Drafts: { "special-use": "\\Drafts", messages: [] },
      Important: { "special-use": "\\Important", messages: [] }, "Sent Mail": { "special-use": "\\Sent", messages: [] },
      Spam: { "special-use": "\\Junk", messages: [] }, Starred: { "special-use": "\\Flagged", messages: [] },
      Trash: { "special-use": "\\Trash", messages: [] },
    } },
    Clients: { messages: [] },
  } },
};

/** A fresh IMAP server for one user. */
async function mailServer(user, storage, plugins = []) {
  const server = hoodiecrow({ plugins: ["SPECIAL-USE", "MOVE", "UIDPLUS", ...plugins], users: { [user]: { password: "pw" } }, storage: structuredClone(storage) });
  await new Promise((r) => server.listen(0, r));
  servers.push(server);
  const port = server.server.address().port;
  const client = async () => { const c = new ImapFlow({ host: "127.0.0.1", port, secure: false, auth: { user, pass: "pw" }, logger: false }); c.on("error", () => {}); await c.connect(); return c; };
  const use = async (work) => { const c = await client(); try { return await work(c); } finally { await c.logout(); } };
  return {
    port,
    deliver: (folder, raw, flags = []) => use((c) => c.append(folder, raw.replace(/\r?\n/g, "\r\n"), flags)),
    count: (folder) => use(async (c) => (await c.status(folder, { messages: true })).messages),
    flags: (folder, uid) => use(async (c) => { const lock = await c.getMailboxLock(folder); try { return [...((await c.fetchOne(String(uid), { flags: true }, { uid: true })).flags ?? [])]; } finally { lock.release(); } }),
    subjects: (folder) => use(async (c) => { const lock = await c.getMailboxLock(folder); try { const out = []; if (c.mailbox.exists) for await (const m of c.fetch("1:*", { envelope: true })) out.push(m.envelope.subject); return out; } finally { lock.release(); } }),
  };
}

const mail = (i, extra = {}) => [
  `From: ${extra.from ?? `Client ${i} <client${i}@lead.test>`}`, `To: ${extra.to ?? "me@acme.test"}`, ...(extra.cc ? [`Cc: ${extra.cc}`] : []),
  `Subject: ${extra.subject ?? `Hello ${i}`}`, `Message-ID: <m${i}-${++n}@lead.test>`, `Date: ${new Date(Date.now() - (100 - i) * 60_000).toUTCString()}`,
  ...(extra.headers ?? []), "", extra.body ?? `Body of email ${i}.`,
].join("\n");

/** A signed-in user with one email ID whose IMAP is the given test server. */
async function connected(storage, plugins) {
  const u = await t.loggedIn();
  const email = `me${++n}@acme.test`;
  const box = await mailServer(email, storage, plugins);
  const res = await u.b.submit("/accounts/new", { provider: "custom", inUse: "yes", email, fromName: "Rahul", password: "pw", dailyLimit: "50", smtpHost: "localhost", smtpPort: String(SMTP), smtpSecurity: "none", imapHost: "localhost", imapPort: String(box.port), imapSecurity: "none" });
  assert.equal(res.status, 303, "connected: " + clean(res).match(/notice bad[^>]*>([^<]*)/)?.[1]);
  const [{ id }] = await q("select a.id from sending_accounts a join members m on m.workspace_id = a.workspace_id join users u on u.id = m.user_id where u.email = $1", [u.email]);
  return { ...u, email, box, id, page: (path = "") => `/mail/${id}${path}` };
}

describe("mailboxes", { concurrency: 1, timeout: 900_000 }, () => {
  test("every email ID is listed, and its folders and newest mail open", async () => {
    const s = await connected(PLAIN);
    await s.box.deliver("INBOX", mail(1, { subject: "Old news" }), ["\\Seen"]);
    await s.box.deliver("INBOX", mail(2, { subject: "New offer", headers: ["MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="b"'], body: '--b\nContent-Type: text/plain\n\nSee the file.\n--b\nContent-Type: text/plain; name="price.txt"\nContent-Disposition: attachment; filename="price.txt"\n\nPrice: 299\n--b--' }));
    await s.box.deliver("Clients", mail(3, { subject: "Client folder mail" }));

    const list = clean(await s.b.go("/mail"));
    assert.match(list, new RegExp(s.email.replace(".", "\\.")));
    assert.match(list, new RegExp(`href="/mail/${s.id}"`));

    const page = clean(await s.b.go(s.page()));
    for (const folder of ["Inbox", "Starred", "Sent", "Drafts", "Archive", "Spam", "Trash", "Folders", "Clients"]) assert.match(page, new RegExp(`>${folder}<`), folder);
    assert.ok(page.indexOf("New offer") < page.indexOf("Old news"), "newest first");
    assert.match(page, /class="unread"[\s\S]*New offer/, "unread mail stands out");
    assert.match(page, /title="Has attachments"/);
    assert.match(page, /aria-label="1 unread"/);
    assert.match(clean(await s.b.go(s.page(`?v=f:${Buffer.from("Clients").toString("base64url")}`))), /Client folder mail/, "the user's own folders open");
  });

  test("reading marks it read; star, archive, spam, not spam, trash and delete forever work on the mail server", async () => {
    const s = await connected(PLAIN);
    await s.box.deliver("INBOX", mail(1, { subject: "Read me", body: "Hello from the client." }));
    const message = clean(await s.b.go(s.page("/1")));
    assert.match(message, /Read me/);
    assert.match(message, /Hello from the client\./);
    assert.ok((await s.box.flags("INBOX", 1)).includes("\\Seen"), "opening marks it read on the server");

    assert.match(done(await s.b.submit(s.page(), { action: "unread", uid: "1" })), /marked as unread/);
    assert.ok(!(await s.box.flags("INBOX", 1)).includes("\\Seen"));
    assert.match(done(await s.b.submit(s.page(), { one: "star:1" })), /Starred/);
    assert.ok((await s.box.flags("INBOX", 1)).includes("\\Flagged"));
    assert.match(clean(await s.b.go(s.page("?v=starred"))), /Read me/, "Starred lists it");

    assert.match(done(await s.b.submit(s.page(), { action: "archive", uid: "1" })), /archived/);
    assert.deepEqual([await s.box.count("INBOX"), await s.box.count("Archive")], [0, 1]);
    // Each move gives the message a new UID in the folder it lands in: 2 and 3 in the inbox, 1 elsewhere.
    assert.match(done(await s.b.submit(s.page("?v=archive"), { action: "inbox", uid: "1" })), /moved to the inbox/);
    assert.match(done(await s.b.submit(s.page(), { action: "spam", uid: "2" })), /moved to spam/);
    assert.equal(await s.box.count("Spam"), 1);
    assert.match(done(await s.b.submit(s.page("?v=spam"), { action: "notspam", uid: "1" })), /moved to the inbox/);
    assert.match(done(await s.b.submit(s.page(), { action: "trash", uid: "3" })), /moved to trash/);
    assert.deepEqual([await s.box.count("INBOX"), await s.box.count("Trash")], [0, 1]);
    assert.match(done(await s.b.submit(s.page("?v=trash"), { action: "delete", uid: "1" })), /deleted forever/);
    assert.equal(await s.box.count("Trash"), 0);

    await s.box.deliver("INBOX", mail(2, { subject: "Another" }));
    await s.box.deliver("Sent", mail(3, { subject: "Sent one" }));
    assert.match(problem(await s.b.submit(s.page(), { action: "archive" })), /Choose at least one email/);
    assert.match(problem(await s.b.submit(s.page("?v=sent"), { action: "archive", uid: "1" })), /Only emails in the inbox can be archived/);
  });

  test("an opened email moved away goes back to its folder", async () => {
    const s = await connected(PLAIN);
    await s.box.deliver("INBOX", mail(1, { subject: "Move me" }));
    const res = await s.b.submit(s.page("/1"), { action: "archive" });
    assert.equal(new URL(res.location, t.BASE).pathname, s.page());
    assert.match(done(res), /archived/);
    assert.match(clean(await s.b.go(s.page("/1"))), /isn’t in this folder any more/);
  });

  test("search and pages of 50", async () => {
    const s = await connected(PLAIN);
    for (let i = 1; i <= 53; i++) await s.box.deliver("INBOX", mail(i, { subject: i === 7 ? "Invoice needle" : `Hello ${i}` }), ["\\Seen"]);
    const first = clean(await s.b.go(s.page()));
    assert.match(first, /1–50 of 53/);
    assert.match(first, /Hello 53/);
    assert.doesNotMatch(first, /Hello 2</);
    const second = clean(await s.b.go(s.page("?p=2")));
    assert.match(second, /51–53 of 53/);
    assert.match(second, />Hello 2</);
    const found = clean(await s.b.go(s.page("?q=needle")));
    assert.match(found, /Invoice needle/);
    assert.match(found, /1–1 of 1/);
  });

  test("replies go out in the thread, quoting the original, and land in Sent", async () => {
    const s = await connected(PLAIN);
    await s.box.deliver("INBOX", mail(1, { subject: "Pricing?", to: s.email, cc: "boss@lead.test, " + s.email, body: "What does it cost?" }));
    const page = clean(await s.b.go(s.page("/1")));
    assert.match(page, /Reply to all \(2\)/, "the sender plus one other person");
    const res = await s.b.submit(s.page("/1"), { body: "It is ₹299 a month.", all: "1" });
    assert.match(clean(res), /Reply sent to 2 people/);
    const sent = await t.until(() => t.inbox().messages.find((m) => m.subject === "Re: Pricing?"), "the reply");
    assert.deepEqual(sent.to.split(", ").sort(), ["boss@lead.test", "client1@lead.test"], "reply-all reaches the sender and the cc, not this email ID");
    assert.match(sent.text, /It is ₹299 a month\./);
    assert.match(sent.text, /> What does it cost\?/);
    assert.match(sent.inReplyTo ?? "", /m1-/, "in the same thread");
    assert.deepEqual(await s.box.subjects("Sent"), ["Re: Pricing?"], "saved in Sent on the mail server");
    assert.match(clean(await s.b.submit(s.page("/1"), { body: " ", all: "0" })), /Write a reply/);
  });

  test("attachments download, and pictures from other sites stay hidden until asked for", async () => {
    const s = await connected(PLAIN);
    await s.box.deliver("INBOX", mail(1, { subject: "File", headers: ["MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="b"'], body: '--b\nContent-Type: text/html\n\n<p>Hi <img src="https://tracker.example/p.gif"></p>\n--b\nContent-Type: text/plain; name="price.txt"\nContent-Disposition: attachment; filename="price.txt"\n\nPrice: 299\n--b--' }));
    const page = clean(await s.b.go(s.page("/1")));
    assert.match(page, /Show pictures/);
    assert.match(page, /img-src data:;/, "remote pictures blocked");
    assert.match(clean(await s.b.go(s.page("/1?images=1"))), /img-src data: https: http:/);
    const link = page.match(/href="(\/api\/mail\/[^"]+)"/)[1].replace(/&amp;/g, "&");
    const file = await s.b.go(link);
    assert.equal(file.status, 200);
    assert.equal(file.text.trim(), "Price: 299");
    assert.equal((await new t.Browser().go(link)).status, 401, "only signed-in people");
  });

  test("Gmail: inbox tabs, Important, Snoozed, All mail and labels; archive goes to All mail", async () => {
    const s = await connected(GMAIL, ["X-GM-EXT-1"]);
    await s.box.deliver("INBOX", mail(1, { subject: "Gmail hello" }));
    const page = clean(await s.b.go(s.page()));
    for (const tab of ["Everything", "Primary", "Promotions", "Social", "Updates", "Forums"]) assert.match(page, new RegExp(`>${tab}<`), tab);
    for (const folder of ["Starred", "Snoozed", "Important", "Sent", "Drafts", "All mail", "Spam", "Trash", "Labels", "Clients"]) assert.match(page, new RegExp(`>${folder}<`), folder);
    assert.match(page, /Gmail search words work here too/);
    // This test server doesn't know Gmail's category: search; real Gmail does. Either way the page still opens.
    assert.match(clean(await s.b.go(s.page("?v=promotions"))), /Promotions isn’t available|Promotions</);
    assert.match(done(await s.b.submit(s.page(), { action: "archive", uid: "1" })), /archived/);
    assert.deepEqual([await s.box.count("INBOX"), await s.box.count("[Gmail]/All Mail")], [0, 1]);
  });

  test("one workspace can't open another's mailbox", async () => {
    const s = await connected(PLAIN);
    await s.box.deliver("INBOX", mail(1, { subject: "Private" }));
    const other = await t.loggedIn();
    // The page streams (it shows "Opening the mailbox…" first), so a missing mailbox is the not-found page, not a 404 status.
    for (const path of [s.page(), s.page("/1")]) {
      const page = clean(await other.b.go(path));
      assert.match(page, /This page doesn’t exist/, path);
      assert.doesNotMatch(page, /Private|me\d+@acme\.test/, path);
    }
    assert.doesNotMatch(clean(await other.b.go("/mail")), new RegExp(s.email.replace(".", "\\.")));
    // Even calling the action directly with the other workspace's id changes nothing.
    Object.assign(process.env, { DATABASE_URL: t.env.DATABASE_URL });
    const M = await import("../src/mailbox.ts");
    const [{ workspace_id: theirs }] = await q("select workspace_id from members m join users u on u.id = m.user_id where u.email = $1", [other.email]);
    assert.match((await M.mailAction(theirs, s.id, "inbox", ["1"], "trash")).error, /isn’t in your workspace/);
    assert.equal(await M.listMailbox(theirs, s.id, "inbox"), null);
    assert.equal(await s.box.count("INBOX"), 1, "nothing was touched");
    assert.equal((await other.b.go(`/api/mail/${s.id}/attachment?uid=1&i=0`)).status, 404);
  });
});
