// Each email ID's own mailbox, read live from its mail server, so MailVayu shows what Gmail, Outlook or Yahoo show:
// the folders and Gmail's inbox tabs, the messages in them, one message at a time, and the everyday actions
// (read, star, archive, spam, delete, reply). Nothing is copied into MailVayu's database; every page asks the
// mail server. Every function takes the caller's workspace id and only opens that workspace's email IDs.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { FetchMessageObject, ImapFlow, ListResponse, MessageStructureObject, SearchObject } from "imapflow";
import { simpleParser, type AddressObject, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import * as z from "zod";
import { canSendThrough, explain, smtpTransport, type Settings } from "./accounts/index.ts";
import { checkMailServer } from "./accounts/network.ts";
import { db } from "./db/index.ts";
import { inboxMessages, sendingAccounts } from "./db/schema.ts";
import { connect } from "./inbox/index.ts";
import { decrypt } from "./secrets.ts";

type Account = typeof sendingAccounts.$inferSelect;
export type Result = { error?: string; done?: string; fields?: Record<string, string> };

export type ViewRole = "inbox" | "starred" | "snoozed" | "important" | "sent" | "drafts" | "all" | "archive" | "spam" | "trash" | "folder";
export type View = {
  id: string;
  label: string;
  /** "main" folders, Gmail's inbox "tabs", and the email ID's own "labels" (Gmail) or folders. */
  group: "main" | "tabs" | "labels";
  role: ViewRole;
  path: string;
  /** Narrows the folder: a Gmail search (X-GM-RAW) or a plain IMAP search. */
  gmail?: string;
  search?: SearchObject;
};
export type Address = { name: string; address: string };
export type MailRow = { uid: number; name: string; address: string; outgoing: boolean; subject: string; date: Date; seen: boolean; starred: boolean; important: boolean; attachment: boolean };
export type MailMessage = {
  uid: number; subject: string; date: Date; from: Address[]; to: Address[]; cc: Address[]; replyTo: Address[];
  html: string | null; text: string; starred: boolean; tooBig: boolean;
  attachments: { index: number; filename: string; contentType: string; size: number }[];
};
type PublicAccount = { id: string; email: string; fromName: string; provider: string };
type Opened = { account: PublicAccount; gmail: boolean; views: View[]; view: View | null; unread: number | null; error?: string };

export const PAGE_SIZE = 50;
const MAX_SOURCE = 25 * 1024 * 1024;
const MAX_INLINE_IMAGES = 3 * 1024 * 1024;
const TABS = [["primary", "Primary"], ["promotions", "Promotions"], ["social", "Social"], ["updates", "Updates"], ["forums", "Forums"]] as const;
/** These providers keep a copy of mail sent over SMTP in Sent by themselves; for the rest MailVayu adds it. */
const SAVES_SENT_ITSELF = new Set(["gmail", "google_workspace", "microsoft", "outlook"]);

/* ---------- folders ---------- */

/** Turns the server's folder list into the views shown on the left, Gmail's tabs included. */
export function buildViews(list: ListResponse[], gmail: boolean): View[] {
  const open = list.filter((m) => !m.flags.has("\\Noselect") && !m.flags.has("\\NonExistent"));
  const special = (flag: string) => open.find((m) => m.specialUse === flag);
  const gmailFolder = (m: ListResponse) => /^\[(gmail|google mail)\]$/i.test(m.parentPath);
  const inboxPath = open.find((m) => m.path.toUpperCase() === "INBOX")?.path ?? "INBOX";
  const views: View[] = [{ id: "inbox", label: "Inbox", group: "main", role: "inbox", path: inboxPath }];
  if (gmail) for (const [id, label] of TABS) views.push({ id, label, group: "tabs", role: "inbox", path: inboxPath, gmail: `category:${id}` });
  const starred = special("\\Flagged");
  views.push(starred ? { id: "starred", label: "Starred", group: "main", role: "starred", path: starred.path }
    : { id: "starred", label: "Starred", group: "main", role: "starred", path: inboxPath, search: { flagged: true } });
  const all = special("\\All");
  if (gmail && all) views.push({ id: "snoozed", label: "Snoozed", group: "main", role: "snoozed", path: all.path, gmail: "in:snoozed" });
  const important = open.find((m) => m.flags.has("\\Important") || (gmail && gmailFolder(m) && /^important$/i.test(m.name)));
  if (important) views.push({ id: "important", label: "Important", group: "main", role: "important", path: important.path });
  const add = (id: string, label: string, m: ListResponse | undefined, role: ViewRole) => { if (m) views.push({ id, label, group: "main", role, path: m.path }); };
  add("sent", "Sent", special("\\Sent"), "sent");
  add("drafts", "Drafts", special("\\Drafts"), "drafts");
  add("all", "All mail", all, "all");
  add("archive", "Archive", special("\\Archive"), "archive");
  add("spam", "Spam", special("\\Junk"), "spam");
  add("trash", "Trash", special("\\Trash"), "trash");

  const used = new Set(views.filter((v) => !v.search && !v.gmail).map((v) => v.path));
  const own = open
    .filter((m) => !used.has(m.path) && m.path.toUpperCase() !== "INBOX" && !/^\[(gmail|google mail)\]$/i.test(m.path))
    .map((m): View => ({
      id: `f:${Buffer.from(m.path).toString("base64url")}`, group: "labels", role: "folder", path: m.path,
      label: m.path.replace(/^\[(gmail|google mail)\]\//i, "").split(m.delimiter || "/").join(" / "),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [...views, ...own];
}

// The folder list changes rarely, so each email ID's views are kept for a few minutes.
const viewCache = new Map<string, { at: number; gmail: boolean; views: View[] }>();
const VIEW_CACHE_MS = 5 * 60_000;

async function viewsFor(account: Account, client: ImapFlow) {
  const key = `${account.id}:${account.imapHost}:${account.username}`;
  const hit = viewCache.get(key);
  if (hit && Date.now() - hit.at < VIEW_CACHE_MS) return hit;
  const gmail = client.capabilities.has("X-GM-EXT-1");
  const entry = { at: Date.now(), gmail, views: buildViews(await client.list(), gmail) };
  viewCache.set(key, entry);
  return entry;
}

/* ---------- opening a mailbox ---------- */

async function ownAccount(workspaceId: string, accountId: unknown) {
  if (!z.uuid().safeParse(accountId).success) return null;
  const [a] = await db.select().from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, accountId as string)));
  return a ?? null;
}
const publicAccount = (a: Account): PublicAccount => ({ id: a.id, email: a.email, fromName: a.fromName, provider: a.provider });

/** Opens the email ID's mailbox, runs `work`, and always logs out. Mail server problems come back as readable text. */
async function withMailbox<T>(account: Account, work: (client: ImapFlow, gmail: boolean, views: View[]) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  if (!account.imapHost || !account.imapPort) return { ok: false, error: "Reading mail isn’t set up for this email ID. Add its IMAP server on the Email accounts page." };
  let client: ImapFlow | null = null;
  try {
    client = await connect(account);
    const { gmail, views } = await viewsFor(account, client);
    return { ok: true, value: await work(client, gmail, views) };
  } catch (e) {
    return { ok: false, error: explain("IMAP", account.imapHost, account.imapPort, e, account.provider) };
  } finally {
    await client?.logout().catch(() => client?.close());
  }
}

const viewOf = (views: View[], id: unknown) => views.find((v) => v.id === id) ?? views[0];
const unreadIn = (client: ImapFlow, path: string) => client.status(path, { unseen: true }).then((s) => (s ? s.unseen ?? null : null)).catch(() => null);

function hasAttachment(node?: MessageStructureObject): boolean {
  if (!node) return false;
  if (node.childNodes?.length) return node.childNodes.some(hasAttachment);
  if (node.disposition === "attachment") return true;
  return node.disposition !== "inline" && Boolean(node.dispositionParameters?.filename || (node.parameters?.name && !/^text\//i.test(node.type)));
}

function row(m: FetchMessageObject, role: ViewRole): MailRow {
  const env = m.envelope;
  const outgoing = role === "sent" || role === "drafts";
  const who = (outgoing ? env?.to?.[0] : env?.from?.[0]) ?? env?.sender?.[0];
  const internal = m.internalDate ? new Date(m.internalDate) : new Date();
  return {
    uid: m.uid, outgoing, name: who?.name || who?.address || (outgoing ? "(no recipient)" : "(unknown sender)"), address: who?.address ?? "",
    // When it arrived, like Gmail shows; the Date header can be anything the sender wrote.
    subject: env?.subject || "(no subject)", date: m.internalDate ? internal : env?.date ? new Date(env.date) : internal,
    seen: m.flags?.has("\\Seen") ?? false, starred: m.flags?.has("\\Flagged") ?? false,
    important: m.labels?.has("\\Important") ?? false, attachment: hasAttachment(m.bodyStructure),
  };
}

/* ---------- reading ---------- */

export type MailboxPage = Opened & { messages: MailRow[]; total: number; page: number; pages: number; q: string };

/** One page of a folder, tab or search, newest first. Null when the email ID isn't this workspace's. */
export async function listMailbox(workspaceId: string, accountId: unknown, viewId: unknown, opts: { page?: unknown; q?: unknown } = {}): Promise<MailboxPage | null> {
  const account = await ownAccount(workspaceId, accountId);
  if (!account) return null;
  const q = typeof opts.q === "string" ? opts.q.trim().slice(0, 200) : "";
  const wanted = Math.max(1, Math.min(100_000, Math.floor(Number(opts.page)) || 1));
  const empty = { messages: [], total: 0, page: 1, pages: 1, q };
  const r = await withMailbox(account, async (client, gmail, views): Promise<MailboxPage> => {
    const view = viewOf(views, viewId);
    const base = { account: publicAccount(account), gmail, views, view, unread: await unreadIn(client, views[0].path) };
    const lock = await client.getMailboxLock(view.path, { readOnly: true });
    try {
      const exists = client.mailbox ? client.mailbox.exists : 0;
      // Gmail understands its own search words (from:, has:attachment …); other servers search the whole message text.
      let criteria: SearchObject | null = view.search ?? null;
      if (view.gmail || (q && gmail)) criteria = { gmraw: [view.gmail, q].filter(Boolean).join(" ") };
      else if (q) criteria = { ...criteria, text: q };
      let uids: number[] | null = null;
      if (criteria) {
        try {
          uids = ((await client.search(criteria, { uid: true })) || []) as number[];
        } catch {
          return { ...base, ...empty, error: view.gmail && !q ? `${view.label} isn’t available for this email ID.` : "This mail server couldn’t run that search. Try simpler words." };
        }
        uids.sort((a, b) => b - a);
      }
      const total = uids ? uids.length : exists;
      const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      const page = Math.min(wanted, pages);
      const messages: MailRow[] = [];
      let range = "";
      if (uids) range = uids.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).join(",");
      else if (total) {
        const end = total - (page - 1) * PAGE_SIZE;
        range = `${Math.max(1, end - PAGE_SIZE + 1)}:${end}`;
      }
      if (range) {
        for await (const m of client.fetch(range, { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true, ...(gmail && { labels: true }) }, { uid: Boolean(uids) })) {
          messages.push(row(m, view.role));
        }
      }
      messages.sort((a, b) => b.uid - a.uid);
      return { ...base, messages, total, page, pages, q };
    } finally {
      lock.release();
    }
  });
  return r.ok ? r.value : { account: publicAccount(account), gmail: false, views: [], view: null, unread: null, error: r.error, ...empty };
}

const list = (a?: AddressObject | AddressObject[]): Address[] =>
  (Array.isArray(a) ? a : a ? [a] : []).flatMap((x) => x.value).filter((v) => v.address).map((v) => ({ name: v.name ?? "", address: (v.address ?? "").toLowerCase() }));
const files = (mail: ParsedMail) => mail.attachments.filter((a) => a.contentDisposition !== "inline" || !a.cid);

/** Shows pictures sent inside the email (cid: links) as data, so they appear without loading anything from outside. */
function inlineImages(mail: ParsedMail) {
  if (typeof mail.html !== "string") return null;
  let html = mail.html, budget = MAX_INLINE_IMAGES;
  for (const a of mail.attachments) {
    if (!a.cid || !/^image\//i.test(a.contentType) || a.size > budget) continue;
    budget -= a.size;
    html = html.split(`cid:${a.cid}`).join(`data:${a.contentType};base64,${a.content.toString("base64")}`);
  }
  return html;
}

export type MailRead = Opened & { message: MailMessage | null };

/** One message, marked read on the mail server like Gmail does. Null when the email ID isn't this workspace's. */
export async function readMail(workspaceId: string, accountId: unknown, viewId: unknown, uid: unknown): Promise<MailRead | null> {
  const account = await ownAccount(workspaceId, accountId);
  const id = z.coerce.number().int().positive().safeParse(uid);
  if (!account || !id.success) return null;
  const r = await withMailbox(account, async (client, gmail, views): Promise<MailRead> => {
    const view = viewOf(views, viewId);
    const base = { account: publicAccount(account), gmail, views, view, unread: null };
    const lock = await client.getMailboxLock(view.path);
    try {
      const head = await client.fetchOne(String(id.data), { uid: true, flags: true, size: true, envelope: true }, { uid: true });
      if (!head) return { ...base, message: null, error: "This email isn’t in this folder any more." };
      const starred = head.flags?.has("\\Flagged") ?? false;
      let message: MailMessage;
      if ((head.size ?? 0) > MAX_SOURCE) {
        const env = head.envelope;
        const addr = (v?: { name?: string; address?: string }[]) => (v ?? []).map((x) => ({ name: x.name ?? "", address: (x.address ?? "").toLowerCase() }));
        message = { uid: id.data, subject: env?.subject || "(no subject)", date: env?.date ? new Date(env.date) : new Date(), from: addr(env?.from), to: addr(env?.to), cc: addr(env?.cc), replyTo: addr(env?.replyTo), html: null, text: "", starred, tooBig: true, attachments: [] };
      } else {
        const full = await client.fetchOne(String(id.data), { source: true }, { uid: true });
        const mail = await simpleParser(full && full.source ? full.source : Buffer.alloc(0));
        message = {
          uid: id.data, subject: mail.subject || "(no subject)", date: mail.date ?? (head.envelope?.date ? new Date(head.envelope.date) : new Date()),
          from: list(mail.from), to: list(mail.to), cc: list(mail.cc), replyTo: list(mail.replyTo),
          html: inlineImages(mail), text: mail.text ?? "", starred, tooBig: false,
          attachments: files(mail).slice(0, 50).map((a, index) => ({ index, filename: a.filename ?? "attachment", contentType: a.contentType ?? "application/octet-stream", size: a.size ?? 0 })),
        };
      }
      if (!head.flags?.has("\\Seen") && view.role !== "drafts") await client.messageFlagsAdd(String(id.data), ["\\Seen"], { uid: true }).catch(() => {});
      return { ...base, message };
    } finally {
      lock.release();
    }
  });
  return r.ok ? r.value : { account: publicAccount(account), gmail: false, views: [], view: null, unread: null, message: null, error: r.error };
}

/** One attachment of a message, for downloading. */
export async function mailAttachment(workspaceId: string, accountId: unknown, viewId: unknown, uid: unknown, index: unknown) {
  const account = await ownAccount(workspaceId, accountId);
  const id = z.coerce.number().int().positive().safeParse(uid);
  const i = z.coerce.number().int().min(0).max(49).safeParse(index);
  if (!account || !id.success || !i.success) return null;
  const r = await withMailbox(account, async (client, _gmail, views) => {
    const lock = await client.getMailboxLock(viewOf(views, viewId).path, { readOnly: true });
    try {
      const m = await client.fetchOne(String(id.data), { source: true, size: true }, { uid: true });
      if (!m || !m.source || (m.size ?? 0) > MAX_SOURCE) return null;
      const file = files(await simpleParser(m.source))[i.data];
      return file ? { filename: file.filename ?? "attachment", contentType: file.contentType ?? "application/octet-stream", content: file.content } : null;
    } finally {
      lock.release();
    }
  });
  return r.ok ? r.value : null;
}

/* ---------- acting ---------- */

export const MAIL_ACTIONS = ["read", "unread", "star", "unstar", "archive", "spam", "notspam", "trash", "delete", "inbox"] as const;
export type MailAction = (typeof MAIL_ACTIONS)[number];

/** Changes one or more messages on the mail server. `moved` is true when they left the folder being looked at. */
export async function mailAction(workspaceId: string, accountId: unknown, viewId: unknown, uids: unknown, action: unknown): Promise<Result & { moved?: boolean }> {
  const ids = z.array(z.coerce.number().int().positive()).min(1).max(500).safeParse((Array.isArray(uids) ? uids : [uids]).filter((u) => u !== "" && u != null));
  const act = z.enum(MAIL_ACTIONS).safeParse(action);
  if (!ids.success) return { error: "Choose at least one email first." };
  if (!act.success) return { error: "That action isn’t available." };
  const account = await ownAccount(workspaceId, accountId);
  if (!account) return { error: "This email ID isn’t in your workspace." };
  const n = ids.data.length;
  const emails = n === 1 ? "Email" : `${n} emails`;
  const r = await withMailbox(account, async (client, gmail, views): Promise<Result & { moved?: boolean }> => {
    const view = viewOf(views, viewId);
    const folder = (role: ViewRole) => views.find((v) => v.role === role && v.group === "main" && !v.search && !v.gmail)?.path;
    const range = ids.data.join(",");
    const move = async (to: string | undefined, done: string, missing: string) => {
      if (!to) return { error: missing };
      if (to === view.path) return { done: "Nothing to move." };
      await client.messageMove(range, to, { uid: true });
      return { done, moved: true };
    };
    const lock = await client.getMailboxLock(view.path);
    try {
      switch (act.data) {
        case "read": await client.messageFlagsAdd(range, ["\\Seen"], { uid: true }); return { done: `${emails} marked as read.` };
        case "unread": await client.messageFlagsRemove(range, ["\\Seen"], { uid: true }); return { done: `${emails} marked as unread.` };
        case "star": await client.messageFlagsAdd(range, ["\\Flagged"], { uid: true }); return { done: n === 1 ? "Starred." : `${n} emails starred.` };
        case "unstar": await client.messageFlagsRemove(range, ["\\Flagged"], { uid: true }); return { done: n === 1 ? "Star removed." : `Stars removed from ${n} emails.` };
        case "archive":
          if (view.role !== "inbox") return { error: "Only emails in the inbox can be archived." };
          // Gmail archives by taking mail out of the inbox into All mail; other providers have an Archive folder.
          return move(gmail ? folder("all") : folder("archive"), `${emails} archived.`, "This email ID has no Archive folder.");
        case "spam": return move(folder("spam"), `${emails} moved to spam.`, "This email ID has no Spam folder.");
        case "notspam":
        case "inbox": return move(views[0].path, `${emails} moved to the inbox.`, "The inbox wasn’t found.");
        case "trash":
          if (view.role === "trash") {
            await client.messageDelete(range, { uid: true });
            return { done: `${emails} deleted forever.`, moved: true };
          }
          return move(folder("trash"), `${emails} moved to trash.`, "This email ID has no Trash folder.");
        case "delete":
          if (view.role !== "trash" && view.role !== "spam") return { error: "Only emails in Trash or Spam can be deleted forever." };
          await client.messageDelete(range, { uid: true });
          return { done: `${emails} deleted forever.`, moved: true };
      }
    } finally {
      lock.release();
    }
  });
  return r.ok ? r.value : { error: r.error };
}

/** Replies to a message (or to everyone on it) from the same email ID, in the same thread, with the original quoted. */
export async function replyMail(workspaceId: string, accountId: unknown, viewId: unknown, uid: unknown, input: { body?: unknown; all?: unknown }): Promise<Result> {
  const body = z.string().trim().min(1, "Write a reply").max(20_000, "Keep the reply under 20,000 characters").safeParse(input.body);
  if (!body.success) return { fields: { body: body.error.issues[0].message } };
  const account = await ownAccount(workspaceId, accountId);
  const id = z.coerce.number().int().positive().safeParse(uid);
  if (!account || !id.success) return { error: "This email isn’t available any more." };
  if (!canSendThrough(account.smtpHost)) return { error: "Sending through real mail servers is switched off on this computer, so the reply wasn’t sent. Set ALLOW_REAL_EMAIL=true in backend/.env to send for real." };
  const me = account.email.toLowerCase();
  const r = await withMailbox(account, async (client, _gmail, views): Promise<Result> => {
    const view = viewOf(views, viewId);
    let mail: ParsedMail;
    const lock = await client.getMailboxLock(view.path, { readOnly: true });
    try {
      const m = await client.fetchOne(String(id.data), { source: true, size: true }, { uid: true });
      if (!m || !m.source || (m.size ?? 0) > MAX_SOURCE) return { error: "This email isn’t in this folder any more." };
      mail = await simpleParser(m.source);
    } finally {
      lock.release();
    }
    const replyTo = list(mail.replyTo).length ? list(mail.replyTo) : list(mail.from);
    let to = replyTo.filter((a) => a.address !== me);
    if (!to.length) to = list(mail.to).filter((a) => a.address !== me); // replying to something this email ID sent
    if (!to.length) return { error: "There’s no one to reply to on this email." };
    const seen = new Set([me, ...to.map((a) => a.address)]);
    const cc = input.all === "1" || input.all === true ? [...list(mail.to), ...list(mail.cc)].filter((a) => !seen.has(a.address) && seen.add(a.address)) : [];
    const original = mail.subject ?? "";
    const subject = /^re:/i.test(original) ? original : `Re: ${original}`;
    const references = [...(Array.isArray(mail.references) ? mail.references : mail.references ? [mail.references] : []), mail.messageId].filter(Boolean).join(" ") || undefined;
    const from = list(mail.from)[0];
    const quoted = (mail.text ?? "").split(/\r?\n/).slice(0, 300).map((l) => `> ${l}`).join("\n");
    const intro = `On ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: process.env.SEND_TIMEZONE || "Asia/Kolkata" }).format(mail.date ?? new Date())}, ${from?.name ? `${from.name} <${from.address}>` : from?.address ?? "someone"} wrote:`;
    const text = `${body.data}\n\n${intro}\n${quoted}`;
    const messageId = `<reply-${randomUUID()}@${me.split("@")[1] ?? "mailvayu.local"}>`;
    const message = { from: { name: account.fromName, address: account.email }, to, cc, subject, text, inReplyTo: mail.messageId ?? undefined, references, messageId };
    // Built once, so the copy saved in Sent is exactly what was sent.
    const raw = (await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" }).sendMail(message)).message as Buffer;
    const server = await checkMailServer(account.smtpHost, account.smtpPort, "smtp");
    if (server.error) return { error: `SMTP: ${server.error}` };
    try {
      await (await smtpTransport({ ...account, password: decrypt(account.passwordEnc) } as Settings, server.address!)).sendMail({ envelope: { from: account.email, to: [...to, ...cc].map((a) => a.address) }, raw });
    } catch (e) {
      return { error: explain("SMTP", account.smtpHost, account.smtpPort, e, account.provider) };
    }
    const sent = views.find((v) => v.role === "sent")?.path;
    if (sent && !SAVES_SENT_ITSELF.has(account.provider)) await client.append(sent, raw, ["\\Seen"]).catch(() => {});
    // Also listed on MailVayu's Sent page and in the conversation on the Inbox page.
    await db.insert(inboxMessages).values({
      workspaceId, accountId: account.id, folder: "sent", uid: null, messageId, inReplyTo: mail.messageId ?? null, refs: references ?? null,
      fromName: account.fromName, fromEmail: account.email, toEmail: to[0].address, counterpart: to[0].address, subject, text, sentAt: new Date(), seen: true,
    });
    return { done: cc.length ? `Reply sent to ${to.length + cc.length} people.` : "Reply sent." };
  });
  return r.ok ? r.value : { error: r.error };
}
