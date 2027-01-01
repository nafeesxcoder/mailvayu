// Each email ID's own mailbox, read live from its mail server, so MailVayu shows what Gmail, Outlook or Yahoo show:
// the folders and Gmail's inbox tabs, the messages in them, one message at a time, and the everyday actions
// (read, star, archive, spam, delete, reply). Nothing is copied into MailVayu's database: pages are read from the
// mail server, and the ones just looked at are kept in memory for two minutes so going back to them is quick.
// Every function takes the caller's workspace id and only opens that workspace's email IDs.
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { FetchMessageObject, ImapFlow, ListResponse, MessageStructureObject, SearchObject } from "imapflow";
import { simpleParser, type AddressObject, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import * as z from "zod";
import { canSendThrough, explain, smtpTransport, type Settings } from "./accounts/index.ts";
import { checkMailServer } from "./accounts/network.ts";
import { db } from "./db/index.ts";
import { campaignRecipients, inboxMessages, sendingAccounts } from "./db/schema.ts";
import { readFiles } from "./files.ts";
import { addressList, connect, getConversation, refusedAmong, SAVES_SENT_ITSELF, sendLikeMailApp } from "./inbox/index.ts";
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
/** For emails MailVayu sent (campaigns, new emails, replies): whether the person replied, as the Sent folder shows it. */
export type SentStatus = "replied" | "bounced" | "opened" | "waiting";
export type MailRow = { uid: number; name: string; address: string; outgoing: boolean; subject: string; date: Date; seen: boolean; starred: boolean; important: boolean; attachment: boolean; status?: SentStatus };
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

const viewKey = (account: Account) => `${account.id}:${account.imapHost}:${account.username}`;

async function viewsFor(account: Account, client: ImapFlow) {
  const key = viewKey(account);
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

// Logging in takes Gmail three to four seconds, so each email ID's connection stays open for a few minutes and the
// next page or action reuses it. While it waits, imapflow keeps the open folder in IDLE, so new mail still shows up.
const KEEP_OPEN_MS = 4 * 60_000;
type Kept = { login: string; client: Promise<ImapFlow>; users: number; timer: ReturnType<typeof setTimeout> | null };
const kept = new Map<string, Kept>();

/** What a connection was opened with: a changed password or server means a new connection. */
const loginOf = (a: Account) => [a.imapHost, a.imapPort, a.imapSecurity, a.username, a.authType, a.passwordEnc].join("\n");

function closeKept(slot: string, entry: Kept) {
  if (kept.get(slot) === entry) kept.delete(slot);
  if (entry.timer) clearTimeout(entry.timer);
  entry.client.then((c) => c.logout().catch(() => c.close()), () => {});
}

/**
 * The email ID's open connection, or a new one when there's none or the server closed it. `slot` keeps a second
 * connection apart, the one that reads Gmail's other tabs in the background, so it never holds up what you clicked.
 */
async function borrow(account: Account, slot = account.id): Promise<Kept & { open: ImapFlow }> {
  let entry = kept.get(slot);
  if (entry && entry.login !== loginOf(account)) {
    closeKept(slot, entry);
    entry = undefined;
  }
  if (entry) {
    entry.users++;
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    const open = await entry.client.catch(() => null);
    if (open?.usable) return Object.assign(entry, { open });
    entry.users--;
    closeKept(slot, entry);
  }
  const fresh: Kept = { login: loginOf(account), client: connect(account), users: 1, timer: null };
  kept.set(slot, fresh);
  try {
    const open = await fresh.client;
    open.on("close", () => { if (kept.get(slot) === fresh) kept.delete(slot); });
    return Object.assign(fresh, { open });
  } catch (e) {
    if (kept.get(slot) === fresh) kept.delete(slot);
    throw e;
  }
}

/** Done with the connection: it waits a few minutes for the next page, unless it broke. */
function giveBack(slot: string, entry: Kept, broken: boolean) {
  entry.users = Math.max(0, entry.users - 1);
  if (broken) return closeKept(slot, entry);
  if (entry.users > 0 || kept.get(slot) !== entry) return;
  entry.timer = setTimeout(() => closeKept(slot, entry), KEEP_OPEN_MS);
  entry.timer.unref?.();
}

/** Runs `work` on the email ID's mailbox over its kept connection. Mail server problems come back as readable text. */
async function withMailbox<T>(account: Account, work: (client: ImapFlow, gmail: boolean, views: View[]) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  if (!account.imapHost || !account.imapPort) return { ok: false, error: "Reading mail isn’t set up for this email ID. Add its IMAP server on the Email accounts page." };
  let lease: (Kept & { open: ImapFlow }) | null = null;
  try {
    lease = await borrow(account);
    const { gmail, views } = await viewsFor(account, lease.open);
    return { ok: true, value: await work(lease.open, gmail, views) };
  } catch (e) {
    return { ok: false, error: explain("IMAP", account.imapHost, account.imapPort, e, account.provider) };
  } finally {
    if (lease) giveBack(account.id, lease, !lease.open.usable);
  }
}

const viewOf = (views: View[], id: unknown) => views.find((v) => v.id === id) ?? views[0];
const unreadIn = (client: ImapFlow, path: string) => client.status(path, { unseen: true }).then((s) => (s ? s.unseen ?? null : null)).catch(() => null);

// The inbox's unread count is asked for at most once a minute; reading or changing mail asks again.
const unreadCache = new Map<string, { at: number; n: number | null }>();
async function unreadFor(account: Account, client: ImapFlow, inbox: string) {
  const hit = unreadCache.get(account.id);
  if (hit && Date.now() - hit.at < 60_000) return hit.n;
  const n = await unreadIn(client, inbox);
  unreadCache.set(account.id, { at: Date.now(), n });
  return n;
}

/* ---------- pages kept for a short while ---------- */

// Gmail's tabs are searches that Gmail takes seconds to answer, so a page just looked at is kept for two minutes and
// opens at once when you come back to it. Reading, starring or marking mail changes the kept pages to match; moving,
// deleting or sending forgets them; the Refresh button always asks the mail server.
const PAGE_CACHE_MS = 2 * 60_000;
/**
 * `exists` is how many messages the folder had when the page was read: a different number means new or gone mail.
 * `sentIds` are the Message-IDs of a Sent page's emails, to look up again whether people replied.
 */
type Found = { messages: MailRow[]; total: number; page: number; pages: number; exists: number; sentIds?: Record<number, string> };
type KeptPage = { at: number; view: View; found: Found };
const pageCache = new Map<string, KeptPage>();
const pageKey = (accountId: string, viewId: string, page: number, q: string) => [accountId, viewId, page, q].join("\n");

function keepPage(accountId: string, view: View, page: number, q: string, found: Found) {
  pageCache.set(pageKey(accountId, view.id, page, q), { at: Date.now(), view, found });
  // A few hundred pages at most: the oldest go first.
  while (pageCache.size > 300) pageCache.delete(pageCache.keys().next().value!);
}
function keptPage(accountId: string, viewId: string, page: number, q: string) {
  const hit = pageCache.get(pageKey(accountId, viewId, page, q));
  return hit && Date.now() - hit.at < PAGE_CACHE_MS ? hit.found : null;
}

/** Forgets an email ID's kept pages (only those of some kinds of folder when `roles` is given), e.g. after mail moved. */
export function forgetPages(accountId: string, roles?: ViewRole[]) {
  for (const [key, entry] of pageCache) {
    if (key.startsWith(`${accountId}\n`) && (!roles || roles.includes(entry.view.role))) pageCache.delete(key);
  }
}

/** Changes messages in the kept pages of one folder, so going back to the list shows them read, unread or starred. */
function touchPages(accountId: string, path: string, uids: number[], change: Partial<Pick<MailRow, "seen" | "starred">>) {
  for (const [key, entry] of pageCache) {
    if (!key.startsWith(`${accountId}\n`) || entry.view.path !== path) continue;
    for (const m of entry.found.messages) if (uids.includes(m.uid)) Object.assign(m, change);
  }
}

/** A page looked at a moment ago, without its folder's search; null when it isn't kept. */
function fromKept(account: Account, viewId: unknown, wanted: number, q: string): { page: MailboxPage; exists: number; sentIds?: Record<number, string> } | null {
  const folders = viewCache.get(viewKey(account));
  const unread = unreadCache.get(account.id);
  if (!folders || Date.now() - folders.at >= VIEW_CACHE_MS || !unread || Date.now() - unread.at >= PAGE_CACHE_MS) return null;
  const view = !viewId && folders.gmail ? folders.views.find((v) => v.id === "primary") : viewOf(folders.views, viewId);
  const found = view && keptPage(account.id, view.id, wanted, q);
  if (!view || !found) return null;
  const { exists, sentIds, ...rest } = found;
  return { page: { account: publicAccount(account), gmail: folders.gmail, views: folders.views, view, unread: unread.n, ...rest, q }, exists, sentIds };
}

/**
 * How many messages a folder has right now, over the open connection: while it idles the mail server tells it about
 * new mail, otherwise one quick NOOP or STATUS asks. Null when there's no open connection: then the page is read anew.
 */
async function countNow(account: Account, path: string): Promise<number | null> {
  const entry = kept.get(account.id);
  if (!entry || entry.login !== loginOf(account)) return null;
  const client = await entry.client.catch(() => null);
  if (!client?.usable) return null;
  entry.users++;
  if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
  try {
    if (client.mailbox && client.mailbox.path === path) {
      if (!client.idling) await client.noop();
      return client.mailbox ? client.mailbox.exists : null;
    }
    const status = await client.status(path, { messages: true });
    return status ? status.messages ?? null : null;
  } catch {
    return null;
  } finally {
    giveBack(account.id, entry, !client.usable);
  }
}

// Reading Gmail's other inbox tabs in the background, over their own connection, at most once at a time per email ID.
const warming = new Set<string>();
function warmTabs(account: Account, views: View[], workspaceId: string) {
  const tabs = views.filter((v) => (v.group === "tabs" || v.id === "inbox") && !keptPage(account.id, v.id, 1, ""));
  if (!tabs.length || warming.has(account.id)) return;
  warming.add(account.id);
  const slot = `${account.id}:tabs`;
  void (async () => {
    let lease: (Kept & { open: ImapFlow }) | null = null;
    try {
      lease = await borrow(account, slot);
      for (const view of tabs) {
        if (keptPage(account.id, view.id, 1, "")) continue;
        const found = await pageOf(lease.open, view, true, "", 1, workspaceId, account.id);
        if (!("error" in found)) keepPage(account.id, view, 1, "", found);
      }
    } catch {
      // Nothing lost: the tab is read when it's opened.
    } finally {
      if (lease) giveBack(slot, lease, !lease.open.usable);
      warming.delete(account.id);
    }
  })();
}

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

/** What happened to emails MailVayu sent from this email ID, found by their Message-ID. */
async function sentStatus(workspaceId: string, accountId: string, ids: string[]) {
  const out = new Map<string, SentStatus>();
  const [campaign, direct] = await Promise.all([
    db.select({ id: campaignRecipients.messageId, replied: campaignRecipients.repliedAt, bounced: campaignRecipients.bouncedAt, opened: campaignRecipients.openedAt })
      .from(campaignRecipients).where(and(eq(campaignRecipients.workspaceId, workspaceId), eq(campaignRecipients.accountId, accountId), inArray(campaignRecipients.messageId, ids))),
    // Written out with table names: the person replied when a later email from them arrived.
    db.execute<{ id: string; replied: boolean }>(sql`
      select m.message_id as id, exists (
        select 1 from inbox_messages x where x.account_id = m.account_id and x.counterpart = m.counterpart and x.folder <> 'sent' and x.sent_at > m.sent_at) as replied
      from inbox_messages m
      where m.workspace_id = ${workspaceId} and m.account_id = ${accountId} and m.folder = 'sent' and ${inArray(sql`m.message_id`, ids)}`),
  ]);
  for (const r of campaign) if (r.id) out.set(r.id, r.replied ? "replied" : r.bounced ? "bounced" : r.opened ? "opened" : "waiting");
  for (const r of direct.rows) if (r.id) out.set(r.id, r.replied ? "replied" : "waiting");
  return out;
}

/* ---------- reading ---------- */

export type MailboxPage = Opened & { messages: MailRow[]; total: number; page: number; pages: number; q: string };

/**
 * One page of a folder, tab or search, newest first. Null when the email ID isn't this workspace's. Without a view,
 * Gmail opens on the Primary tab like the Gmail app does, and other mail servers on the inbox.
 */
export async function listMailbox(workspaceId: string, accountId: unknown, viewId: unknown, opts: { page?: unknown; q?: unknown; fresh?: boolean } = {}): Promise<MailboxPage | null> {
  const account = await ownAccount(workspaceId, accountId);
  if (!account) return null;
  const q = typeof opts.q === "string" ? opts.q.trim().slice(0, 200) : "";
  const wanted = Math.max(1, Math.min(100_000, Math.floor(Number(opts.page)) || 1));
  const empty = { messages: [], total: 0, page: 1, pages: 1, q };
  // Refresh asks the mail server again for every tab; otherwise a page seen a moment ago opens at once.
  if (opts.fresh) {
    forgetPages(account.id);
    unreadCache.delete(account.id);
  } else {
    // Only while the folder still has the same messages: new mail always shows.
    const kept = fromKept(account, viewId, wanted, q);
    if (kept && (await countNow(account, kept.page.view!.path)) === kept.exists) {
      // Whether people replied comes from MailVayu's own records, which change without the folder changing.
      if (kept.sentIds) {
        const status = await sentStatus(workspaceId, account.id, [...new Set(Object.values(kept.sentIds))]);
        for (const m of kept.page.messages) m.status = status.get(kept.sentIds[m.uid] ?? "");
      }
      return kept.page;
    }
  }
  const r = await withMailbox(account, async (client, gmail, views): Promise<MailboxPage> => {
    const unread = await unreadFor(account, client, views[0].path);
    const primary = !viewId && gmail ? views.find((v) => v.id === "primary") : undefined;
    let view = primary ?? viewOf(views, viewId);
    let found = await pageOf(client, view, gmail, q, wanted, workspaceId, account.id);
    // A server that doesn't know Gmail's tabs opens on the whole inbox instead.
    if ("error" in found && primary && !q) {
      view = views[0];
      found = await pageOf(client, view, gmail, q, wanted, workspaceId, account.id);
    }
    if (!("error" in found)) {
      keepPage(account.id, view, wanted, q, found);
      // Looking at one of Gmail's inbox tabs: the others are read in the background, so switching to them is quick.
      if (gmail && !q && wanted === 1 && (view.group === "tabs" || view.id === "inbox")) warmTabs(account, views, workspaceId);
    }
    const base = { account: publicAccount(account), gmail, views, view, unread };
    if ("error" in found) return { ...base, ...empty, error: found.error };
    const { exists: _exists, sentIds: _sentIds, ...shown } = found;
    return { ...base, ...shown, q };
  });
  return r.ok ? r.value : { account: publicAccount(account), gmail: false, views: [], view: null, unread: null, error: r.error, ...empty };
}

/**
 * Opens an email ID's mailbox ahead of time: the login, its folders and first page, and for Gmail the other tabs.
 * The Mailboxes page does this for the first few email IDs, as logging in to Gmail takes seconds. Already open: nothing.
 */
export async function warmMailbox(workspaceId: string, accountId: unknown) {
  if (typeof accountId !== "string" || kept.has(accountId)) return;
  await listMailbox(workspaceId, accountId, undefined).catch(() => null);
}

/** One page of one view: its search (when it has one), then the messages' summaries. */
async function pageOf(client: ImapFlow, view: View, gmail: boolean, q: string, wanted: number, workspaceId: string, accountId: string) {
  // A folder already open on the kept connection is asked for news first, so mail that arrived since shows up.
  const alreadyOpen = client.mailbox && client.mailbox.path === view.path;
  const lock = await client.getMailboxLock(view.path);
  try {
    if (alreadyOpen) await client.noop();
    const exists = client.mailbox ? client.mailbox.exists : 0;
    // Gmail understands its own search words (from:, has:attachment …); other servers search the whole message text.
    let criteria: SearchObject | null = view.search ?? null;
    if (view.gmail || (q && gmail)) criteria = { gmraw: [view.gmail, q].filter(Boolean).join(" ") };
    else if (q) criteria = { ...criteria, text: q };
    let uids: number[] | null = null;
    if (criteria) {
      // imapflow answers false (rather than failing) when the server refuses a search.
      const found = await client.search(criteria, { uid: true }).catch(() => false as const);
      if (found === false) return { error: view.gmail && !q ? `${view.label} isn’t available for this email ID.` : "This mail server couldn’t run that search. Try simpler words." };
      uids = [...(found ?? [])].sort((a, b) => b - a);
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
    const ids = new Map<number, string>();
    if (range) {
      for await (const m of client.fetch(range, { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true, ...(gmail && { labels: true }) }, { uid: Boolean(uids) })) {
        messages.push(row(m, view.role));
        if (m.envelope?.messageId) ids.set(m.uid, m.envelope.messageId);
      }
    }
    messages.sort((a, b) => b.uid - a.uid);
    // In Sent, emails MailVayu sent show whether the person replied.
    if (view.role === "sent" && ids.size) {
      const status = await sentStatus(workspaceId, accountId, [...new Set(ids.values())]);
      for (const m of messages) m.status = status.get(ids.get(m.uid) ?? "");
    }
    return { messages, total, page, pages, exists, ...(view.role === "sent" && { sentIds: Object.fromEntries(ids) }) };
  } finally {
    lock.release();
  }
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
      if (!head.flags?.has("\\Seen") && view.role !== "drafts") {
        await client.messageFlagsAdd(String(id.data), ["\\Seen"], { uid: true }).catch(() => {});
        // The list it came from shows it read when you go back, without asking the mail server again.
        touchPages(account.id, view.path, [id.data], { seen: true });
        const unread = unreadCache.get(account.id);
        if (unread && unread.n && view.path === views[0].path) unread.n--;
        else if (view.path === views[0].path) unreadCache.delete(account.id);
      }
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
    const lock = await client.getMailboxLock(viewOf(views, viewId).path);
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

export const MAIL_ACTIONS = ["read", "unread", "star", "unstar", "archive", "spam", "notspam", "trash", "delete", "inbox", "move", "empty"] as const;
export type MailAction = (typeof MAIL_ACTIONS)[number];

/**
 * Changes one or more messages on the mail server. `moved` is true when they left the folder being looked at.
 * "move" takes the folder or label to move to as `target`; "empty" deletes everything in Trash or Spam.
 */
export async function mailAction(workspaceId: string, accountId: unknown, viewId: unknown, uids: unknown, action: unknown, target?: unknown): Promise<Result & { moved?: boolean }> {
  const act = z.enum(MAIL_ACTIONS).safeParse(action);
  if (!act.success) return { error: "That action isn’t available." };
  const ids = act.data === "empty" ? { success: true as const, data: [] as number[] }
    : z.array(z.coerce.number().int().positive()).min(1).max(500).safeParse((Array.isArray(uids) ? uids : [uids]).filter((u) => u !== "" && u != null));
  if (!ids.success) return { error: "Choose at least one email first." };
  const account = await ownAccount(workspaceId, accountId);
  if (!account) return { error: "This email ID isn’t in your workspace." };
  const n = ids.data.length;
  const emails = n === 1 ? "Email" : `${n} emails`;
  const run = async (client: ImapFlow, gmail: boolean, views: View[], view: View): Promise<Result & { moved?: boolean }> => {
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
        case "move": {
          // Only real folders and labels: not searches like Starred, Snoozed or Gmail's tabs.
          const to = views.find((v) => v.id === target && !v.search && !v.gmail);
          if (!to) return { error: "Choose the folder to move them to." };
          return move(to.path, `${emails} moved to ${to.label}.`, "");
        }
        case "empty":
          if (view.role !== "trash" && view.role !== "spam") return { error: "Only Trash and Spam can be emptied." };
          if (client.mailbox && client.mailbox.exists) await client.messageDelete("1:*");
          return { done: view.role === "trash" ? "Trash emptied." : "Spam emptied.", moved: true };
      }
      return { error: "That action isn’t available." };
    } finally {
      lock.release();
    }
  };
  const r = await withMailbox(account, async (client, gmail, views): Promise<Result & { moved?: boolean }> => {
    const view = viewOf(views, viewId);
    const result = await run(client, gmail, views, view);
    // Kept pages match the mail server again: flags are changed in them, anything that moved mail forgets them.
    if (!result.error) {
      const flags = { read: { seen: true }, unread: { seen: false }, star: { starred: true }, unstar: { starred: false } } as const;
      if (act.data in flags) touchPages(account.id, view.path, ids.data, flags[act.data as keyof typeof flags]);
      else forgetPages(account.id);
    }
    unreadCache.set(account.id, { at: Date.now(), n: await unreadIn(client, views[0].path) });
    return result;
  });
  return r.ok ? r.value : { error: r.error };
}

/** Replies to a message (or to everyone on it) from the same email ID, in the same thread, with the original quoted. */
export async function replyMail(workspaceId: string, accountId: unknown, viewId: unknown, uid: unknown, input: { body?: unknown; all?: unknown; files?: unknown }): Promise<Result> {
  const body = z.string().trim().min(1, "Write a reply").max(20_000, "Keep the reply under 20,000 characters").safeParse(input.body);
  if (!body.success) return { fields: { body: body.error.issues[0].message } };
  const files = await readFiles(input.files);
  if (!files.files) return { error: files.error };
  const account = await ownAccount(workspaceId, accountId);
  const id = z.coerce.number().int().positive().safeParse(uid);
  if (!account || !id.success) return { error: "This email isn’t available any more." };
  if (!canSendThrough(account.smtpHost)) return { error: "Sending through real mail servers is switched off on this computer, so the reply wasn’t sent. Set ALLOW_REAL_EMAIL=true in backend/.env to send for real." };
  const me = account.email.toLowerCase();
  const r = await withMailbox(account, async (client, _gmail, views): Promise<Result> => {
    const view = viewOf(views, viewId);
    let mail: ParsedMail;
    const lock = await client.getMailboxLock(view.path);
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
    const message = { from: { name: account.fromName, address: account.email }, to, cc, subject, text, inReplyTo: mail.messageId ?? undefined, references, messageId, attachments: files.files };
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
    forgetPages(account.id, ["sent"]);
    return { done: cc.length ? `Reply sent to ${to.length + cc.length} people.` : "Reply sent." };
  });
  return r.ok ? r.value : { error: r.error };
}

/** At most this much is forwarded at once: the email's own attachments plus any added. */
const MAX_FORWARD = 20 * 1024 * 1024;
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Forwards a message with its attachments from the same email ID, like Gmail's Forward, with an optional note. */
export async function forwardMail(workspaceId: string, accountId: unknown, viewId: unknown, uid: unknown, input: { to?: unknown; body?: unknown; files?: unknown }): Promise<Result> {
  const to = addressList(input.to);
  if (!to.list) return { fields: { to: to.error } };
  if (!to.list.length) return { fields: { to: "Enter who to forward it to" } };
  if (to.list.length > 20) return { fields: { to: "Forward to 20 people or fewer at once." } };
  const note = typeof input.body === "string" ? input.body.trim().slice(0, 20_000) : "";
  const added = await readFiles(input.files);
  if (!added.files) return { error: added.error };
  const account = await ownAccount(workspaceId, accountId);
  const id = z.coerce.number().int().positive().safeParse(uid);
  if (!account || !id.success) return { error: "This email isn’t available any more." };
  const refused = await refusedAmong(workspaceId, to.list);
  if (refused) return { fields: { to: refused } };
  if (!canSendThrough(account.smtpHost)) return { error: "Sending through real mail servers is switched off on this computer, so nothing was sent. Set ALLOW_REAL_EMAIL=true in backend/.env to send for real." };
  const r = await withMailbox(account, async (client, _gmail, views): Promise<Result> => {
    const view = viewOf(views, viewId);
    let mail: ParsedMail;
    const lock = await client.getMailboxLock(view.path);
    try {
      const m = await client.fetchOne(String(id.data), { source: true, size: true }, { uid: true });
      if (!m || !m.source || (m.size ?? 0) > MAX_SOURCE) return { error: "This email isn’t in this folder any more, or it’s too large to forward." };
      mail = await simpleParser(m.source);
    } finally {
      lock.release();
    }
    // The email's own attachments go along, pictures inside it included, as Gmail does.
    const carried = mail.attachments.map((a) => ({ filename: a.filename ?? "attachment", contentType: a.contentType, content: a.content, ...(a.cid && { cid: a.cid }) }));
    if ([...carried, ...added.files].reduce((t, f) => t + f.content.length, 0) > MAX_FORWARD) return { error: "This email and its attachments are too large to forward (over 20 MB)." };
    const original = mail.subject ?? "";
    const subject = /^fwd?:/i.test(original) ? original : `Fwd: ${original}`;
    const named = (people: Address[]) => people.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ");
    const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: process.env.SEND_TIMEZONE || "Asia/Kolkata" }).format(mail.date ?? new Date());
    const head = ["---------- Forwarded message ---------", `From: ${named(list(mail.from))}`, `Date: ${when}`, `Subject: ${original}`, `To: ${named(list(mail.to))}`, ...(list(mail.cc).length ? [`Cc: ${named(list(mail.cc))}`] : [])];
    const text = [note, head.join("\n"), mail.text ?? ""].filter(Boolean).join("\n\n");
    const html = mail.html ? `${note ? `<p>${escapeHtml(note).replace(/\n/g, "<br>")}</p>` : ""}<div>${head.map(escapeHtml).join("<br>")}</div><br>${mail.html}` : undefined;
    const me = account.email.toLowerCase();
    const messageId = `<fwd-${randomUUID()}@${me.split("@")[1] ?? "mailvayu.local"}>`;
    const message = { from: { name: account.fromName, address: account.email }, to: to.list, subject, text, html, messageId, attachments: [...carried, ...added.files] };
    // Built once, so the copy saved in Sent is exactly what was sent.
    const raw = (await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" }).sendMail(message)).message as Buffer;
    const server = await checkMailServer(account.smtpHost, account.smtpPort, "smtp");
    if (server.error) return { error: `SMTP: ${server.error}` };
    try {
      await (await smtpTransport({ ...account, password: decrypt(account.passwordEnc) } as Settings, server.address!)).sendMail({ envelope: { from: account.email, to: to.list }, raw });
    } catch (e) {
      return { error: explain("SMTP", account.smtpHost, account.smtpPort, e, account.provider) };
    }
    const sent = views.find((v) => v.role === "sent")?.path;
    if (sent && !SAVES_SENT_ITSELF.has(account.provider)) await client.append(sent, raw, ["\\Seen"]).catch(() => {});
    await db.insert(inboxMessages).values({
      workspaceId, accountId: account.id, folder: "sent", uid: null, messageId, inReplyTo: null, refs: null,
      fromName: account.fromName, fromEmail: account.email, toEmail: to.list[0], counterpart: to.list[0], subject, text, sentAt: new Date(), seen: true,
    });
    forgetPages(account.id, ["sent"]);
    return { done: to.list.length === 1 ? `Forwarded to ${to.list[0]}.` : `Forwarded to ${to.list.length} people.` };
  });
  return r.ok ? r.value : { error: r.error };
}

/* ---------- All inboxes: whole conversations ---------- */

export const CONVERSATION_ACTIONS = ["read", "unread", "archive", "trash"] as const;

/**
 * Mark read or unread, archive or delete whole conversations of All inboxes, ticked like Gmail's rows.
 * `keys` are "<email ID>:<other person>". The mail server is changed first; MailVayu's copy only when that worked.
 * Archive and delete take the conversation out of All inboxes (its emails go to All mail or Trash on the server).
 */
export async function conversationAction(workspaceId: string, keys: unknown, action: unknown): Promise<Result> {
  const act = z.enum(CONVERSATION_ACTIONS).safeParse(action);
  if (!act.success) return { error: "That action isn’t available." };
  const list = (Array.isArray(keys) ? keys : [keys]).filter((k): k is string => typeof k === "string" && k.includes(":")).slice(0, 500);
  if (!list.length) return { error: "Choose at least one conversation first." };
  // Grouped by email ID, each conversation's other person in lower case, as stored.
  const byAccount = new Map<string, Set<string>>();
  for (const key of list) {
    const [accountId, ...rest] = key.split(":");
    if (!z.uuid().safeParse(accountId).success) continue;
    byAccount.set(accountId, (byAccount.get(accountId) ?? new Set()).add(rest.join(":").toLowerCase()));
  }
  let changed = 0;
  let problem: string | undefined;
  for (const [accountId, people] of byAccount) {
    const account = await ownAccount(workspaceId, accountId);
    if (!account) continue;
    const mine = and(eq(inboxMessages.workspaceId, workspaceId), eq(inboxMessages.accountId, account.id), inArray(inboxMessages.counterpart, [...people]));
    const rows = await db.select({ id: inboxMessages.id, uid: inboxMessages.uid, folder: inboxMessages.folder, counterpart: inboxMessages.counterpart, sentAt: inboxMessages.sentAt })
      .from(inboxMessages).where(mine).orderBy(sql`${inboxMessages.sentAt} desc`);
    const received = rows.filter((r) => r.folder !== "sent");
    // Unread, as in Gmail, marks the newest email of each conversation only.
    const picked = act.data === "unread" ? [...people].map((p) => received.find((r) => r.counterpart === p)).filter((r) => r !== undefined) : received;
    const uids = (folder: string) => picked.filter((r) => r.folder === folder && r.uid !== null).map((r) => String(r.uid));
    let failed = false;
    if (account.imapHost) {
      for (const folder of ["inbox", "spam"]) {
        const ids = uids(folder);
        // Spam isn't archived: it stays in Spam on the mail server, as in Gmail.
        if (!ids.length || (act.data === "archive" && folder === "spam")) continue;
        const r = await mailAction(workspaceId, account.id, folder, ids, act.data);
        if (r.error) { problem ??= `${account.email}: ${r.error}`; failed = true; }
      }
    }
    if (failed) continue;
    if (act.data === "read" || act.data === "unread") {
      if (picked.length) await db.update(inboxMessages).set({ seen: act.data === "read" }).where(inArray(inboxMessages.id, picked.map((r) => r.id)));
    } else {
      // Archive keeps spam where it is; delete takes everything of the conversation out of All inboxes.
      const gone = act.data === "archive" ? rows.filter((r) => r.folder !== "spam") : rows;
      if (gone.length) await db.delete(inboxMessages).where(inArray(inboxMessages.id, gone.map((r) => r.id)));
    }
    changed += people.size;
  }
  if (!changed) return { error: problem ?? "These conversations no longer exist." };
  const what = changed === 1 ? "Conversation" : `${changed} conversations`;
  const done = { read: `${what} marked as read.`, unread: `${what} marked as unread.`, archive: `${what} archived.`, trash: `${what} moved to trash.` }[act.data];
  return problem ? { done, error: problem } : { done };
}

/**
 * Forwards one email of an All inboxes conversation. An email received in the inbox or spam is forwarded from the
 * mail server with its attachments, like Gmail; one MailVayu sent (a reply or a campaign email) from its text.
 */
export async function forwardStored(workspaceId: string, key: unknown, messageId: unknown, input: { to?: unknown; body?: unknown; files?: unknown }): Promise<Result> {
  if (typeof key !== "string" || typeof messageId !== "string") return { error: "This email isn’t available any more." };
  const convo = await getConversation(workspaceId, key);
  const m = convo?.messages.find((x) => x.id === messageId);
  if (!convo || !m) return { error: "This email isn’t available any more." };
  if (m.uid !== null && (m.folder === "inbox" || m.folder === "spam")) return forwardMail(workspaceId, convo.account.id, m.folder, m.uid, input);

  const to = addressList(input.to);
  if (!to.list) return { fields: { to: to.error } };
  if (!to.list.length) return { fields: { to: "Enter who to forward it to" } };
  if (to.list.length > 20) return { fields: { to: "Forward to 20 people or fewer at once." } };
  const note = typeof input.body === "string" ? input.body.trim().slice(0, 20_000) : "";
  const added = await readFiles(input.files);
  if (!added.files) return { error: added.error };
  const account = await ownAccount(workspaceId, convo.account.id);
  if (!account) return { error: "This email isn’t available any more." };
  const refused = await refusedAmong(workspaceId, to.list);
  if (refused) return { fields: { to: refused } };
  if (!canSendThrough(account.smtpHost)) return { error: "Sending through real mail servers is switched off on this computer, so nothing was sent. Set ALLOW_REAL_EMAIL=true in backend/.env to send for real." };
  const original = m.subject ?? "";
  const subject = /^fwd?:/i.test(original) ? original : `Fwd: ${original}`;
  const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: process.env.SEND_TIMEZONE || "Asia/Kolkata" }).format(m.sentAt);
  const from = m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail;
  const head = ["---------- Forwarded message ---------", `From: ${from}`, `Date: ${when}`, `Subject: ${original}`, `To: ${m.toEmail}`];
  const text = [note, head.join("\n"), m.text ?? ""].filter(Boolean).join("\n\n");
  const id = `<fwd-${randomUUID()}@${account.email.split("@")[1] ?? "mailvayu.local"}>`;
  const failed = await sendLikeMailApp(account, { from: { name: account.fromName, address: account.email }, to: to.list, subject, text, messageId: id, attachments: added.files }, to.list);
  if (failed) return { error: failed };
  await db.insert(inboxMessages).values({
    workspaceId, accountId: account.id, folder: "sent", uid: null, messageId: id, inReplyTo: null, refs: null,
    fromName: account.fromName, fromEmail: account.email, toEmail: to.list[0], counterpart: to.list[0], subject, text, sentAt: new Date(), seen: true,
  });
  forgetPages(account.id, ["sent"]);
  return { done: to.list.length === 1 ? `Forwarded to ${to.list[0]}.` : `Forwarded to ${to.list.length} people.` };
}
