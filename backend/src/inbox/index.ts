// The inbox: mail read over IMAP from every email ID that has IMAP set up, replies sent from MailVayu,
// and lead status. Every workspace function takes the caller's workspace id and stays inside it.
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import type Mail from "nodemailer/lib/mailer";
import * as z from "zod";
import { canSendThrough, credentials, explain, smtpTransport, type Settings } from "../accounts/index.ts";
import { checkMailServer } from "../accounts/network.ts";
import { db } from "../db/index.ts";
import { campaignRecipients, campaigns, events, imapState, inboxMessages, leads, sendingAccounts, suppressions } from "../db/schema.ts";
import { readFiles } from "../files.ts";
import { decrypt } from "../secrets.ts";
import { asksToStop, personalise } from "../sending/render.ts";

type Account = typeof sendingAccounts.$inferSelect;
type Folder = "inbox" | "spam";
export type Result = { error?: string; done?: string; fields?: Record<string, string> };

const FIRST_SYNC_DAYS = 30;
const MAX_PER_SYNC = 200;
const MAX_SOURCE = 5 * 1024 * 1024;
const uuidLike = z.uuid();

/* ---------- IMAP ---------- */

export async function connect(account: Account) {
  if (!account.imapHost || !account.imapPort) throw new Error("No IMAP");
  const server = await checkMailServer(account.imapHost, account.imapPort, "imap");
  if (server.error) throw Object.assign(new Error(server.error), { code: "ECONNECTION" });
  const client = new ImapFlow({
    host: server.address!, port: account.imapPort, secure: account.imapSecurity === "ssl",
    doSTARTTLS: account.imapSecurity === "starttls" ? true : account.imapSecurity === "none" ? false : undefined,
    servername: account.imapHost, auth: await credentials({ ...account, password: decrypt(account.passwordEnc) } as Settings),
    logger: false, connectionTimeout: 15_000, greetingTimeout: 15_000,
  });
  client.on("error", () => {});
  await client.connect();
  return client;
}

/** Addresses typed into To, Cc or Bcc, separated by commas, semicolons or spaces. */
export function addressList(value: unknown): { list: string[]; error?: undefined } | { error: string; list?: undefined } {
  const parts = (typeof value === "string" ? value : "").split(/[,;\s]+/).map((p) => p.trim().toLowerCase().replace(/^<|>$/g, "")).filter(Boolean);
  const bad = parts.find((p) => p.length > 254 || !z.email().safeParse(p).success);
  if (bad) return { error: `${bad.slice(0, 80)} isn’t a valid email address` };
  return { list: [...new Set(parts)] };
}

/** The first of these addresses that unsubscribed, bounced or was blocked, in words, or null. */
export async function refusedAmong(workspaceId: string, addresses: string[]) {
  if (!addresses.length) return null;
  const [hit] = await db.select({ email: suppressions.email, reason: suppressions.reason }).from(suppressions)
    .where(and(eq(suppressions.workspaceId, workspaceId), inArray(suppressions.email, addresses))).limit(1);
  if (!hit) return null;
  const who = addresses.length === 1 ? "This address" : hit.email;
  return hit.reason === "manual" ? `You blocked ${addresses.length === 1 ? "this address" : hit.email}. Allow it again on the Contacts page first.` : `${who} unsubscribed or bounced, so it can’t be emailed.`;
}

/** Providers that put mail sent through their SMTP server into Sent by themselves. */
export const SAVES_SENT_ITSELF = new Set(["gmail", "google_workspace", "microsoft", "outlook"]);

/** The Sent folder's name on this server, found by its special-use flag or by name. */
export async function sentFolder(client: ImapFlow) {
  const list = await client.list();
  return (list.find((m) => m.specialUse === "\\Sent") ?? list.find((m) => /^(sent|sent items|sent mail|sent messages)$/i.test(m.name)))?.path ?? null;
}

/**
 * Sends one email the way a mail app does: through the email ID's SMTP server, then a copy into its Sent folder
 * when the provider doesn't keep one itself. Returns the problem in words, or null when it was sent.
 */
export async function sendLikeMailApp(account: Account, message: Mail.Options, to: string[]) {
  // Built once, so the copy kept in Sent is exactly what was sent.
  const raw = (await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" }).sendMail(message)).message as Buffer;
  const server = await checkMailServer(account.smtpHost, account.smtpPort, "smtp");
  if (server.error) return `SMTP: ${server.error}`;
  try {
    await (await smtpTransport({ ...account, password: decrypt(account.passwordEnc) } as Settings, server.address!)).sendMail({ envelope: { from: account.email, to }, raw });
  } catch (e) {
    return explain("SMTP", account.smtpHost, account.smtpPort, e, account.provider);
  }
  if (account.imapHost && !SAVES_SENT_ITSELF.has(account.provider)) {
    const client = await connect(account).catch(() => null);
    if (client) {
      const sent = await sentFolder(client).catch(() => null);
      if (sent) await client.append(sent, raw, ["\\Seen"]).catch(() => {});
      await client.logout().catch(() => {});
    }
  }
  return null;
}

/** The server's names for the folders MailVayu reads. Spam is found by its special-use flag, or by name. */
async function folderPaths(client: ImapFlow) {
  const list = await client.list();
  const spam = list.find((m) => m.specialUse === "\\Junk") ?? list.find((m) => /^(spam|junk|junk e-?mail|bulk mail)$/i.test(m.name));
  return { inbox: "INBOX", spam: spam?.path } as Record<Folder, string | undefined>;
}

const campaignIds = (text: string) => [...new Set([...text.matchAll(/<([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})@/gi)].map((m) => m[1].toLowerCase()))];

/**
 * Whether a delivery notice means the address is refused for good. A delivery report says so in its Action and
 * Status lines (failed, 5.x.x). "Delayed" notices (4.x.x) and a full mailbox are temporary: the address still works.
 * Notices without a report fall back to the usual wording of a permanent failure.
 */
export function isPermanentBounce(raw: string) {
  const report = raw.slice(0, 20_000);
  if (/^\s*Action:\s*(delayed|delivered|relayed|expanded)\b/im.test(report) && !/^\s*Action:\s*failed\b/im.test(report)) return false;
  if (/mailbox (is )?full|over ?quota|quota exceeded|insufficient (system )?storage|4\.2\.2/i.test(report)) return false;
  if (/^\s*Action:\s*failed\b/im.test(report) || /^\s*Status:\s*5\.\d{1,3}\.\d{1,3}/im.test(report)) return true;
  if (/^\s*Status:\s*4\.\d{1,3}\.\d{1,3}/im.test(report)) return false;
  return /address not found|does ?n[o']t exist|no such (user|mailbox|address)|user unknown|unknown user|recipient (address )?rejected|mailbox unavailable|invalid (recipient|address|mailbox)|account (has been )?disabled|\b55[0-4]\b|\b5\.1\.[0-9]\b/i.test(report);
}

/** Unsubscribes someone who replied "stop": never emailed again, and anything still queued for them is skipped. */
async function optOut(workspaceId: string, r: { id: string; campaignId: string; email: string }) {
  await db.insert(suppressions).values({ workspaceId, email: r.email, reason: "unsubscribed" })
    .onConflictDoUpdate({ target: [suppressions.workspaceId, suppressions.email], set: { reason: "unsubscribed" } });
  const [first] = await db.update(campaignRecipients).set({ unsubscribedAt: new Date() })
    .where(and(eq(campaignRecipients.id, r.id), sql`${campaignRecipients.unsubscribedAt} is null`)).returning({ id: campaignRecipients.id });
  if (first) await db.insert(events).values({ workspaceId, campaignId: r.campaignId, recipientId: r.id, type: "unsubscribe" });
  await db.update(campaignRecipients).set({ status: "skipped", lastError: "Unsubscribed" })
    .where(and(eq(campaignRecipients.workspaceId, workspaceId), eq(campaignRecipients.email, r.email), eq(campaignRecipients.status, "pending")));
}

/** Links a received message to the campaign email it answers, or records a bounce. */
async function connectToCampaign(account: Account, mail: ParsedMail, raw: string) {
  const from = mail.from?.value?.[0]?.address?.toLowerCase() ?? "";
  const bounce = /mailer-daemon|postmaster/i.test(from) || /multipart\/report/i.test(mail.headers.get("content-type")?.toString() ?? "")
    || /report-type=.?delivery-status/i.test(raw.slice(0, 4000));
  const refs = bounce ? campaignIds(raw) : campaignIds([mail.inReplyTo ?? "", ...(Array.isArray(mail.references) ? mail.references : [mail.references ?? ""])].join(" "));
  if (!refs.length) return { recipientId: null, bounce };
  const [r] = await db.select({ id: campaignRecipients.id, campaignId: campaignRecipients.campaignId, email: campaignRecipients.email, repliedAt: campaignRecipients.repliedAt, bouncedAt: campaignRecipients.bouncedAt })
    .from(campaignRecipients).where(and(eq(campaignRecipients.workspaceId, account.workspaceId), inArray(campaignRecipients.id, refs), isNotNull(campaignRecipients.sentAt))).limit(1);
  if (!r) return { recipientId: null, bounce };
  // A temporary notice (delayed, mailbox full) is kept in the inbox but doesn't stop emails to the address.
  if (bounce && isPermanentBounce(raw)) {
    if (!r.bouncedAt) {
      await db.update(campaignRecipients).set({ bouncedAt: new Date() }).where(eq(campaignRecipients.id, r.id));
      await db.insert(events).values({ workspaceId: account.workspaceId, campaignId: r.campaignId, recipientId: r.id, type: "bounce" });
    }
    await db.insert(suppressions).values({ workspaceId: account.workspaceId, email: r.email, reason: "bounced" }).onConflictDoNothing();
  } else if (from === r.email) {
    if (!r.repliedAt) {
      await db.update(campaignRecipients).set({ repliedAt: new Date() }).where(eq(campaignRecipients.id, r.id));
      await db.insert(events).values({ workspaceId: account.workspaceId, campaignId: r.campaignId, recipientId: r.id, type: "reply" });
    }
    // Every campaign email says "just reply stop": such a reply puts the person on the unsubscribe list.
    if (asksToStop(mail.text ?? "")) await optOut(account.workspaceId, r);
  }
  return { recipientId: r.id, bounce };
}

async function syncFolder(client: ImapFlow, account: Account, folder: Folder, path: string) {
  const lock = await client.getMailboxLock(path, { readOnly: true });
  try {
    const box = client.mailbox;
    if (!box) return 0;
    const validity = String(box.uidValidity);
    const [state] = await db.select().from(imapState).where(and(eq(imapState.accountId, account.id), eq(imapState.folder, folder)));
    let last = state?.uidValidity === validity ? state.lastUid : 0;
    if (state && state.uidValidity !== validity) await db.delete(inboxMessages).where(and(eq(inboxMessages.accountId, account.id), eq(inboxMessages.folder, folder), isNotNull(inboxMessages.uid)));

    let uids: number[];
    if (!box.exists) uids = [];
    else if (last === 0) uids = ((await client.search({ since: new Date(Date.now() - FIRST_SYNC_DAYS * 86_400_000) }, { uid: true })) || []) as number[];
    else uids = ((await client.search({ uid: `${last + 1}:*` }, { uid: true })) || []) as number[];
    uids = uids.filter((u) => u > last).sort((a, b) => a - b).slice(-MAX_PER_SYNC);

    let stored = 0;
    if (uids.length) {
      for await (const m of client.fetch(uids.join(","), { uid: true, source: true, internalDate: true, flags: true, size: true }, { uid: true })) {
        last = Math.max(last, m.uid);
        if (!m.source || (m.size ?? 0) > MAX_SOURCE) continue;
        const raw = m.source.toString("utf8");
        const mail = await simpleParser(m.source);
        const fromAddr = mail.from?.value?.[0];
        const link = await connectToCampaign(account, mail, raw);
        const toAddr = Array.isArray(mail.to) ? mail.to[0]?.value?.[0]?.address : mail.to?.value?.[0]?.address;
        await db.insert(inboxMessages).values({
          workspaceId: account.workspaceId, accountId: account.id, folder, uid: m.uid,
          messageId: mail.messageId ?? null, inReplyTo: mail.inReplyTo ?? null,
          refs: (Array.isArray(mail.references) ? mail.references.join(" ") : mail.references ?? null)?.slice(0, 4000) ?? null,
          fromName: (fromAddr?.name ?? "").slice(0, 200), fromEmail: (fromAddr?.address ?? "").toLowerCase().slice(0, 254),
          toEmail: (toAddr ?? account.email).toLowerCase().slice(0, 254), counterpart: (fromAddr?.address ?? "unknown").toLowerCase().slice(0, 254),
          subject: (mail.subject ?? "").slice(0, 500), text: (mail.text ?? "").slice(0, 100_000),
          html: typeof mail.html === "string" ? mail.html.slice(0, 500_000) : null,
          sentAt: mail.date ?? (m.internalDate instanceof Date ? m.internalDate : new Date()), seen: m.flags?.has("\\Seen") ?? false,
          recipientId: link.recipientId, isBounce: link.bounce,
          attachments: mail.attachments.filter((a) => a.contentDisposition !== "inline" || !a.cid).slice(0, 20).map((a) => ({ filename: (a.filename ?? "attachment").slice(0, 200), contentType: (a.contentType ?? "application/octet-stream").slice(0, 100), size: a.size ?? 0 })),
        }).onConflictDoNothing();
        stored++;
      }
    }
    await db.insert(imapState).values({ accountId: account.id, folder, uidValidity: validity, lastUid: last })
      .onConflictDoUpdate({ target: [imapState.accountId, imapState.folder], set: { uidValidity: validity, lastUid: last } });
    return stored;
  } finally {
    lock.release();
  }
}

/** Reads new mail in INBOX and the spam folder of one email ID. Records problems on the account, never throws. */
export async function syncAccount(account: Account) {
  let client: ImapFlow | null = null;
  try {
    client = await connect(account);
    const paths = await folderPaths(client);
    let n = 0;
    for (const folder of ["inbox", "spam"] as Folder[]) if (paths[folder]) n += await syncFolder(client, account, folder, paths[folder]!);
    await db.update(sendingAccounts).set({ imapError: null, imapSyncedAt: new Date() }).where(eq(sendingAccounts.id, account.id));
    return n;
  } catch (e) {
    await db.update(sendingAccounts).set({ imapError: explain("IMAP", account.imapHost ?? "", account.imapPort ?? 0, e, account.provider), imapSyncedAt: new Date() }).where(eq(sendingAccounts.id, account.id));
    return 0;
  } finally {
    await client?.logout().catch(() => client?.close());
  }
}

/** Claims up to `limit` email IDs whose inbox wasn't read in the last `everyMinutes` minutes and reads them together. */
export async function syncDueMailboxes(limit = 3, everyMinutes = 2) {
  const due = await db.execute<{ id: string }>(sql`
    update sending_accounts set imap_synced_at = now()
    where id in (
      select id from sending_accounts a
      where a.imap_host is not null and a.status <> 'paused'
        and (a.imap_synced_at is null or a.imap_synced_at < now() - make_interval(mins => ${everyMinutes}))
        and exists (select 1 from workspaces w where w.id = a.workspace_id and w.status = 'active')
      order by a.imap_synced_at nulls first limit ${limit}
      for update skip locked)
    returning id`);
  // Read at the same time: each inbox is a separate server connection, and most of the time is spent waiting on it.
  await Promise.allSettled(due.rows.map(async ({ id }) => {
    const [account] = await db.select().from(sendingAccounts).where(eq(sendingAccounts.id, id));
    if (account) await syncAccount(account);
  }));
  return due.rows.length;
}

/** Reads one workspace's inboxes now, e.g. when someone presses Refresh. */
export async function syncWorkspace(workspaceId: string) {
  const accounts = await db.select().from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), isNotNull(sendingAccounts.imapHost)));
  let n = 0;
  for (const a of accounts) n += await syncAccount(a);
  return n;
}

/* ---------- reading ---------- */

export type Filter = "all" | "unread" | "replies" | "interested" | "meeting" | "not_interested" | "not_now" | "spam";

type Conversation = { account_id: string; account_email: string; counterpart: string; from_name: string; person_name: string; subject: string; text: string; sent_at: Date; folder: string; unread: number; replied: boolean; lead: string | null; total: number; found: number; preview: string; key: string };

/** Conversations shown on one page of All inboxes, like Gmail's 50 a page. */
export const INBOX_PAGE_SIZE = 50;

/**
 * The newest message of each conversation (one email ID and one other person), newest first, 50 a page.
 * Returns the page's conversations and how many there are in all.
 */
export async function listConversations(workspaceId: string, opts: { filter?: Filter; accountId?: string; q?: string; page?: number }): Promise<{ page: number; total: number; pages: number; rows: Conversation[] }> {
  const filter = opts.filter ?? "all";
  const account = opts.accountId && uuidLike.safeParse(opts.accountId).success ? opts.accountId : null;
  const like = opts.q?.trim() ? `%${opts.q.trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const lead = ["interested", "meeting", "not_interested", "not_now"].includes(filter) ? filter : null;
  const page = Math.max(1, Math.min(1000, Math.floor(Number(opts.page) || 1)));
  const rows = await db.execute<{ account_id: string; account_email: string; counterpart: string; from_name: string; person_name: string; subject: string; text: string; sent_at: Date; folder: string; unread: number; replied: boolean; lead: string | null; total: number; found: number }>(sql`
    with latest as (
      select distinct on (m.account_id, m.counterpart) m.account_id, m.counterpart, m.from_name, m.subject, m.text, m.sent_at, m.folder
      from inbox_messages m
      where m.workspace_id = ${workspaceId} and not m.is_bounce
        ${account ? sql`and m.account_id = ${account}` : sql``}
        ${filter === "spam" ? sql`and m.folder = 'spam'` : sql`and m.folder <> 'spam'`}
      order by m.account_id, m.counterpart, m.sent_at desc
    ), shown as (
      select l.*, a.email as account_email,
        -- Show the other person's name even when the newest message is our own reply.
        coalesce((select nullif(x.from_name, '') from inbox_messages x where x.account_id = l.account_id and x.counterpart = l.counterpart and x.folder <> 'sent' order by x.sent_at desc limit 1), '') as person_name,
        (select count(*)::int from inbox_messages x where x.account_id = l.account_id and x.counterpart = l.counterpart and not x.seen and x.folder <> 'sent') as unread,
        (select count(*)::int from inbox_messages x where x.account_id = l.account_id and x.counterpart = l.counterpart) as total,
        exists (select 1 from inbox_messages x where x.account_id = l.account_id and x.counterpart = l.counterpart and x.recipient_id is not null) as replied,
        ld.status as lead
      from latest l join sending_accounts a on a.id = l.account_id and a.workspace_id = ${workspaceId}
      left join leads ld on ld.workspace_id = ${workspaceId} and ld.email = l.counterpart
      where true
        ${like ? sql`and (l.counterpart ilike ${like} or l.from_name ilike ${like} or l.subject ilike ${like})` : sql``}
        ${lead ? sql`and ld.status = ${lead}` : sql``}
    )
    select *, count(*) over ()::int as found from shown
    where (folder <> 'sent' or total > 1)
      ${filter === "unread" ? sql`and unread > 0` : sql``}
      ${filter === "replies" ? sql`and replied` : sql``}
    order by sent_at desc limit ${INBOX_PAGE_SIZE} offset ${(page - 1) * INBOX_PAGE_SIZE}`);
  // Past the last page (say every conversation on it was just deleted): show the last page that has some.
  if (!rows.rows.length && page > 1) {
    const firstPage = await listConversations(workspaceId, { ...opts, page: 1 });
    return firstPage.pages > 1 ? listConversations(workspaceId, { ...opts, page: firstPage.pages }) : firstPage;
  }
  const total = rows.rows[0]?.found ?? 0;
  return {
    page, total, pages: Math.max(1, Math.ceil(total / INBOX_PAGE_SIZE)),
    rows: rows.rows.map((r) => ({ ...r, preview: r.text.replace(/\s+/g, " ").slice(0, 140), key: `${r.account_id}:${r.counterpart}` })),
  };
}

/** All messages between one email ID and one person, oldest first. Marks them read. */
export async function getConversation(workspaceId: string, key: string) {
  const [accountId, ...rest] = key.split(":");
  const counterpart = rest.join(":").toLowerCase();
  if (!uuidLike.safeParse(accountId).success || !counterpart) return null;
  const [account] = await db.select({ id: sendingAccounts.id, email: sendingAccounts.email, fromName: sendingAccounts.fromName }).from(sendingAccounts)
    .where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, accountId)));
  if (!account) return null;
  const messages = await db.select().from(inboxMessages)
    .where(and(eq(inboxMessages.workspaceId, workspaceId), eq(inboxMessages.accountId, accountId), eq(inboxMessages.counterpart, counterpart)))
    .orderBy(inboxMessages.sentAt).limit(200);
  if (!messages.length) return null;
  const sends = await db.select({ id: campaignRecipients.id, sentAt: campaignRecipients.sentAt, email: campaignRecipients.email, firstName: campaignRecipients.firstName, lastName: campaignRecipients.lastName, company: campaignRecipients.company, subject: campaigns.subject, heading: campaigns.heading, body: campaigns.body, campaign: campaigns.name })
    .from(campaignRecipients).innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId))
    .where(and(eq(campaignRecipients.workspaceId, workspaceId), eq(campaignRecipients.accountId, accountId), eq(campaignRecipients.email, counterpart), isNotNull(campaignRecipients.sentAt)));
  const fromCampaigns = sends.map((s) => ({
    ...messages[0], id: s.id, folder: "sent" as const, uid: null, messageId: null, inReplyTo: null, refs: null, html: null, attachments: [], seen: true,
    recipientId: s.id, isBounce: false, fromName: account.fromName, fromEmail: account.email, toEmail: counterpart, sentAt: s.sentAt!,
    subject: personalise(s.subject, s), text: personalise([s.heading, s.body].filter(Boolean).join("\n\n"), s), campaign: s.campaign,
  }));
  // Oldest first. An email's Date has whole seconds only, so a reply could look older than the email it answers
  // when both fall in the same second: within one second, the emails from this email ID go first.
  const second = (d: Date) => Math.floor(d.getTime() / 1000);
  const thread = [...messages.map((m) => ({ ...m, campaign: null as string | null })), ...fromCampaigns]
    .sort((a, b) => second(a.sentAt) - second(b.sentAt) || Number(a.folder !== "sent") - Number(b.folder !== "sent") || a.sentAt.getTime() - b.sentAt.getTime());
  await db.update(inboxMessages).set({ seen: true }).where(and(eq(inboxMessages.accountId, accountId), eq(inboxMessages.counterpart, counterpart), eq(inboxMessages.seen, false)));
  const [lead] = await db.select({ status: leads.status }).from(leads).where(and(eq(leads.workspaceId, workspaceId), eq(leads.email, counterpart)));
  return { account, counterpart, messages: thread, lead: lead?.status ?? null };
}

export async function unreadCount(workspaceId: string) {
  const [{ n }] = await db.select({ n: sql<number>`count(distinct (${inboxMessages.accountId}, ${inboxMessages.counterpart}))::int` }).from(inboxMessages)
    .where(and(eq(inboxMessages.workspaceId, workspaceId), eq(inboxMessages.seen, false), eq(inboxMessages.folder, "inbox"), eq(inboxMessages.isBounce, false)));
  return n;
}

/* ---------- acting ---------- */

/** Replies to the newest received message of a conversation, from the same email ID, in the same thread. */
export async function sendReply(workspaceId: string, key: string, body: unknown, uploads?: unknown): Promise<Result> {
  const text = z.string().trim().min(1, "Write a reply").max(20_000, "Keep the reply under 20,000 characters").safeParse(body);
  if (!text.success) return { fields: { body: text.error.issues[0].message } };
  const files = await readFiles(uploads);
  if (!files.files) return { error: files.error };
  const convo = await getConversation(workspaceId, key);
  if (!convo) return { error: "This conversation no longer exists." };
  const last = [...convo.messages].reverse().find((m) => m.folder !== "sent");
  if (!last) return { error: "There’s nothing to reply to yet." };
  const [account] = await db.select().from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, convo.account.id)));
  if (!canSendThrough(account.smtpHost)) return { error: "Sending through real mail servers is switched off on this computer, so the reply wasn’t sent. Set ALLOW_REAL_EMAIL=true in backend/.env to send for real." };
  const subject = /^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`;
  const references = [last.refs, last.messageId].filter(Boolean).join(" ") || undefined;
  const domain = account.email.split("@")[1] ?? "mailvayu.local";
  const messageId = `<reply-${crypto.randomUUID()}@${domain}>`;
  const to = last.fromEmail || convo.counterpart;
  const problem = await sendLikeMailApp(account, {
    from: { name: account.fromName, address: account.email }, to, subject, text: text.data,
    inReplyTo: last.messageId ?? undefined, references, messageId, attachments: files.files,
  }, [to]);
  if (problem) return { error: problem };
  await db.insert(inboxMessages).values({
    workspaceId, accountId: account.id, folder: "sent", uid: null, messageId, inReplyTo: last.messageId, refs: references ?? null,
    fromName: account.fromName, fromEmail: account.email, toEmail: convo.counterpart, counterpart: convo.counterpart,
    subject, text: text.data, sentAt: new Date(), seen: true,
  });
  return { done: "Reply sent." };
}

export async function setLead(workspaceId: string, email: unknown, status: unknown) {
  const address = z.string().trim().toLowerCase().max(254).pipe(z.email()).safeParse(email);
  if (!address.success) return false;
  // Only people who wrote to this workspace can be marked.
  const [known] = await db.select({ id: inboxMessages.id }).from(inboxMessages).where(and(eq(inboxMessages.workspaceId, workspaceId), eq(inboxMessages.counterpart, address.data))).limit(1);
  if (!known) return false;
  if (status === "none") {
    await db.delete(leads).where(and(eq(leads.workspaceId, workspaceId), eq(leads.email, address.data)));
    return true;
  }
  const parsed = z.enum(["interested", "meeting", "not_interested", "not_now"]).safeParse(status);
  if (!parsed.success) return false;
  await db.insert(leads).values({ workspaceId, email: address.data, status: parsed.data })
    .onConflictDoUpdate({ target: [leads.workspaceId, leads.email], set: { status: parsed.data, updatedAt: new Date() } });
  return true;
}

/** Moves a message out of the spam folder on the mail server, then reads the inbox again so it shows there. */
export async function notSpam(workspaceId: string, messageId: unknown): Promise<Result> {
  if (!uuidLike.safeParse(messageId).success) return { error: "This message no longer exists." };
  const [m] = await db.select().from(inboxMessages).where(and(eq(inboxMessages.workspaceId, workspaceId), eq(inboxMessages.id, messageId as string), eq(inboxMessages.folder, "spam")));
  if (!m || m.uid === null) return { error: "This message is no longer in spam." };
  const [account] = await db.select().from(sendingAccounts).where(eq(sendingAccounts.id, m.accountId));
  let client: ImapFlow | null = null;
  try {
    client = await connect(account);
    const { spam } = await folderPaths(client);
    if (!spam) return { error: "The spam folder wasn’t found on the mail server." };
    const lock = await client.getMailboxLock(spam);
    try { await client.messageMove(String(m.uid), "INBOX", { uid: true }); } finally { lock.release(); }
  } catch (e) {
    return { error: explain("IMAP", account.imapHost ?? "", account.imapPort ?? 0, e, account.provider) };
  } finally {
    await client?.logout().catch(() => client?.close());
  }
  // The inbox copy comes back with a new UID on the next read; drop the spam copy so it isn't listed twice.
  await db.delete(inboxMessages).where(eq(inboxMessages.id, m.id));
  await syncAccount(account);
  return { done: "Moved to the inbox." };
}


/* ---------- compose, attachments, read state ---------- */

/** Starts a new conversation from one of the workspace's email IDs. */
export async function sendNew(workspaceId: string, input: Record<string, unknown>, uploads?: unknown): Promise<Result & { key?: string }> {
  const parsed = z.object({
    accountId: z.uuid({ error: "Choose the email ID to send from" }),
    subject: z.string().trim().min(1, "Write a subject").max(200, "Use 200 characters or fewer"),
    body: z.string().trim().min(1, "Write a message").max(20_000, "Keep the message under 20,000 characters"),
  }).safeParse(input);
  // To can hold several people, like Gmail; Cc and Bcc are optional.
  const [toList, ccList, bccList] = [addressList(input.to), addressList(input.cc), addressList(input.bcc)];
  const fields: Record<string, string> = parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
  if (toList.error || !toList.list?.length) fields.to = toList.error ?? "Enter a valid email address";
  if (ccList.error) fields.cc = ccList.error;
  if (bccList.error) fields.bcc = bccList.error;
  if (!fields.to && toList.list!.length + (ccList.list?.length ?? 0) + (bccList.list?.length ?? 0) > 20) fields.to = "Send to 20 people or fewer at once. Use a campaign for more.";
  if (!parsed.success || Object.keys(fields).length) return { fields };
  const { accountId, subject, body } = parsed.data;
  const [tos, ccs, bccs] = [toList.list!, ccList.list!, bccList.list!];
  const to = tos[0];
  const [account] = await db.select().from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, accountId)));
  if (!account) return { fields: { accountId: "Choose the email ID to send from" } };
  // Someone who unsubscribed or bounced isn't written to from here either.
  const refused = await refusedAmong(workspaceId, [...tos, ...ccs, ...bccs]);
  if (refused) return { fields: { to: refused } };
  const files = await readFiles(uploads);
  if (!files.files) return { error: files.error };
  if (!canSendThrough(account.smtpHost)) return { error: "Sending through real mail servers is switched off on this computer, so nothing was sent. Set ALLOW_REAL_EMAIL=true in backend/.env to send for real." };
  const domain = account.email.split("@")[1] ?? "mailvayu.local";
  const messageId = `<new-${crypto.randomUUID()}@${domain}>`;
  const problem = await sendLikeMailApp(account, { from: { name: account.fromName, address: account.email }, to: tos, cc: ccs, bcc: bccs, subject, text: body, messageId, attachments: files.files }, [...tos, ...ccs, ...bccs]);
  if (problem) return { error: problem };
  await db.insert(inboxMessages).values({ workspaceId, accountId, folder: "sent", uid: null, messageId, fromName: account.fromName, fromEmail: account.email, toEmail: to, counterpart: to, subject, text: body, sentAt: new Date(), seen: true });
  return { done: "Email sent.", key: `${accountId}:${to}` };
}

/** Fetches one attachment from the mail server. Only for messages in this workspace. */
export async function attachment(workspaceId: string, messageId: unknown, index: number) {
  if (!uuidLike.safeParse(messageId).success || !Number.isInteger(index) || index < 0 || index > 19) return null;
  const [m] = await db.select().from(inboxMessages).where(and(eq(inboxMessages.workspaceId, workspaceId), eq(inboxMessages.id, messageId as string)));
  if (!m || m.uid === null || m.folder === "sent" || !m.attachments[index]) return null;
  const [account] = await db.select().from(sendingAccounts).where(eq(sendingAccounts.id, m.accountId));
  let client: ImapFlow | null = null;
  try {
    client = await connect(account);
    const paths = await folderPaths(client);
    const path = paths[m.folder as Folder];
    if (!path) return null;
    const lock = await client.getMailboxLock(path, { readOnly: true });
    try {
      const msg = await client.fetchOne(String(m.uid), { source: true }, { uid: true });
      if (!msg || !msg.source) return null;
      const mail = await simpleParser(msg.source);
      const files = mail.attachments.filter((a) => a.contentDisposition !== "inline" || !a.cid);
      const file = files[index];
      return file ? { filename: file.filename ?? "attachment", content: file.content } : null;
    } finally {
      lock.release();
    }
  } catch {
    return null;
  } finally {
    await client?.logout().catch(() => client?.close());
  }
}

/** Marks messages read on the mail server too, so Gmail or Outlook show them as read. Best effort. */
export async function markReadOnServer(workspaceId: string, key: string) {
  const [accountId, ...rest] = key.split(":");
  const counterpart = rest.join(":").toLowerCase();
  if (!uuidLike.safeParse(accountId).success) return;
  const [account] = await db.select().from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, accountId)));
  if (!account?.imapHost) return;
  const rows = await db.select({ uid: inboxMessages.uid, folder: inboxMessages.folder }).from(inboxMessages)
    .where(and(eq(inboxMessages.accountId, accountId), eq(inboxMessages.counterpart, counterpart), isNotNull(inboxMessages.uid)));
  if (!rows.length) return;
  let client: ImapFlow | null = null;
  try {
    client = await connect(account);
    const paths = await folderPaths(client);
    for (const folder of ["inbox", "spam"] as Folder[]) {
      const uids = rows.filter((r) => r.folder === folder).map((r) => r.uid);
      if (!uids.length || !paths[folder]) continue;
      const lock = await client.getMailboxLock(paths[folder]!);
      try { await client.messageFlagsAdd(uids.join(","), ["\\Seen"], { uid: true }); } finally { lock.release(); }
    }
  } catch {
    // Reading still works in MailVayu; the mail app just keeps them unread.
  } finally {
    await client?.logout().catch(() => client?.close());
  }
}
