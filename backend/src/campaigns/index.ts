// Campaigns: drafts, launching, pausing, test sends, results, and the public unsubscribe and tracking links.
// Every workspace function takes the caller's workspace id and only touches that workspace's rows.
import { and, asc, count, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import * as z from "zod";
import { canSendThrough, smtpTransport, explain, warmupLimit, type Settings } from "../accounts/index.ts";
import { checkMailServer } from "../accounts/network.ts";
import { allow } from "../auth/rate-limit.ts";
import { db } from "../db/index.ts";
import { campaignAccounts, campaignFiles, campaignRecipients, campaigns, contacts, events, listMembers, lists, sendingAccounts, suppressions, workspaces } from "../db/schema.ts";
import { campaignAttachments, readFiles, type FileInfo } from "../files.ts";
import { decrypt } from "../secrets.ts";
import { canSend, NEEDS_PLAN } from "../billing/index.ts";
import { checkClick, readToken } from "../sending/links.ts";
import { renderEmail } from "../sending/render.ts";
import { emailedBefore, emailedToday, roomToday, startDueCampaigns } from "../sending/worker.ts";
import { parsePasted } from "./paste.ts";
import { systemSettings } from "../system.ts";

export type Result = { error?: string; fields?: Record<string, string>; done?: string; id?: string };
export type { FileInfo } from "../files.ts";
const uuidLike = z.uuid();
const ok = (v: unknown): v is string => uuidLike.safeParse(v).success;

const draftSchema = z.object({
  name: z.string().trim().max(120, "Use 120 characters or fewer").catch(""),
  listId: z.string().catch(""),
  /** The people to send to, pasted from a spreadsheet. */
  toText: z.string().max(200_000, "Paste up to 100 people at a time").catch(""),
  accountIds: z.array(z.string()).catch([]),
  subject: z.string().trim().max(200, "Use 200 characters or fewer").catch(""),
  heading: z.string().trim().max(200, "Use 200 characters or fewer").catch(""),
  body: z.string().max(20_000, "Keep the message under 20,000 characters").catch(""),
  buttonText: z.string().trim().max(60, "Use 60 characters or fewer").catch(""),
  buttonUrl: z.string().trim().max(2000).catch(""),
  // Off unless asked for: the open-tracking picture and tracked links make Gmail file mail under Promotions.
  trackOpens: z.boolean().catch(false),
  trackClicks: z.boolean().catch(false),
});
export type Draft = z.infer<typeof draftSchema>;

const EDITABLE = ["draft", "scheduled"] as const;

/** A campaign is known by its subject: "Hello {{first_name|there}}" is listed as "Hello [First name]". */
export const nameFromSubject = (subject: string) =>
  subject.replace(/\{\{\s*(\w+)[^}]*\}\}/g, (_, key: string) => `[${key[0].toUpperCase()}${key.slice(1).toLowerCase().replace(/_/g, " ")}]`).trim().slice(0, 120) || "Untitled email";

/* ---------- reading ---------- */

const stats = {
  total: sql<number>`count(${campaignRecipients.id})::int`,
  sent: sql<number>`count(${campaignRecipients.sentAt})::int`,
  opened: sql<number>`count(${campaignRecipients.openedAt})::int`,
  clicked: sql<number>`count(${campaignRecipients.clickedAt})::int`,
  replied: sql<number>`count(${campaignRecipients.repliedAt})::int`,
  bounced: sql<number>`count(${campaignRecipients.bouncedAt})::int`,
  unsubscribed: sql<number>`count(${campaignRecipients.unsubscribedAt})::int`,
  pending: sql<number>`(count(*) filter (where ${campaignRecipients.status} in ('pending', 'sending')))::int`,
  failed: sql<number>`(count(*) filter (where ${campaignRecipients.status} = 'failed'))::int`,
};

type CampaignStatus = typeof campaigns.$inferSelect.status;
/** `status` picks one status; `statuses` any of several. */
type CampaignFilter = { status?: CampaignStatus; statuses?: CampaignStatus[]; q?: string; offset?: number };

export async function listCampaigns(workspaceId: string, limit = 100, filter: CampaignFilter = {}) {
  return db.select({
    id: campaigns.id, name: campaigns.name, status: campaigns.status, listName: lists.name, pasted: sql<boolean>`(${campaigns.toText} <> '')`, scheduledAt: campaigns.scheduledAt,
    startedAt: campaigns.startedAt, completedAt: campaigns.completedAt, updatedAt: campaigns.updatedAt,
    trackOpens: campaigns.trackOpens, trackClicks: campaigns.trackClicks, buttonUrl: campaigns.buttonUrl, ...stats,
  }).from(campaigns)
    .leftJoin(lists, eq(lists.id, campaigns.listId))
    .leftJoin(campaignRecipients, eq(campaignRecipients.campaignId, campaigns.id))
    .where(and(
      eq(campaigns.workspaceId, workspaceId),
      filter.status ? eq(campaigns.status, filter.status) : filter.statuses?.length ? inArray(campaigns.status, filter.statuses) : undefined,
      filter.q ? sql`strpos(lower(concat_ws(' ', ${campaigns.name}, ${campaigns.subject}, ${lists.name})), lower(${filter.q})) > 0` : undefined,
    ))
    .groupBy(campaigns.id, lists.name).orderBy(desc(campaigns.createdAt), desc(campaigns.id)).limit(limit).offset(filter.offset ?? 0);
}

export async function getCampaign(workspaceId: string, id: string) {
  if (!ok(id)) return null;
  const [c] = await db.select().from(campaigns).where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, id)));
  if (!c) return null;
  const [chosen, [s], perAccount] = await Promise.all([
    db.select({ id: campaignAccounts.accountId }).from(campaignAccounts).where(eq(campaignAccounts.campaignId, id)),
    db.select(stats).from(campaignRecipients).where(eq(campaignRecipients.campaignId, id)),
    db.select({ email: sendingAccounts.email, sent: sql<number>`count(${campaignRecipients.sentAt})::int` }).from(campaignRecipients)
      .innerJoin(sendingAccounts, eq(sendingAccounts.id, campaignRecipients.accountId))
      .where(eq(campaignRecipients.campaignId, id)).groupBy(sendingAccounts.email).orderBy(asc(sendingAccounts.email)),
  ]);
  return { ...c, accountIds: chosen.map((a) => a.id), stats: s, perAccount, files: await fileList(workspaceId, id) };
}

/** Recent problems for one campaign, newest first. */
export async function campaignProblems(workspaceId: string, id: string) {
  if (!ok(id)) return [];
  return db.select({ email: campaignRecipients.email, status: campaignRecipients.status, lastError: campaignRecipients.lastError })
    .from(campaignRecipients)
    .where(and(eq(campaignRecipients.workspaceId, workspaceId), eq(campaignRecipients.campaignId, id), isNotNull(campaignRecipients.lastError)))
    .orderBy(desc(campaignRecipients.nextAttemptAt)).limit(20);
}

/** Why a sending campaign might be waiting, in words. */
export async function waitingReason(workspaceId: string, id: string) {
  const rows = await db.execute<{ email: string; status: string; daily_limit: number; sent: number; smtp_host: string }>(sql`
    select a.email, a.status, ${warmupLimit("a")} as daily_limit, coalesce(d.sent, 0) as sent, a.smtp_host
    from campaign_accounts ca join sending_accounts a on a.id = ca.account_id and a.workspace_id = ${workspaceId}
    left join account_daily d on d.account_id = a.id and d.day = (now() at time zone ${process.env.SEND_TIMEZONE || "Asia/Kolkata"})::date
    where ca.campaign_id = ${id}`);
  const list = rows.rows;
  if (!list.length) return "None of this campaign’s email IDs exist any more. Cancel it and create a new one.";
  if (list.every((a) => !canSendThrough(a.smtp_host))) return "Sending through real mail servers is switched off on this computer (ALLOW_REAL_EMAIL), so emails are waiting.";
  const working = list.filter((a) => a.status === "active");
  if (!working.length) return "Every email ID on this campaign is paused or needs attention. Fix one on the Email accounts page and sending continues.";
  if (working.every((a) => a.sent >= a.daily_limit)) return "Every email ID has reached today’s limit. Sending continues tomorrow.";
  return null;
}

/* ---------- drafts ---------- */

async function ownedIds(workspaceId: string, draft: Draft) {
  const [list] = ok(draft.listId) ? await db.select({ id: lists.id }).from(lists).where(and(eq(lists.workspaceId, workspaceId), eq(lists.id, draft.listId))) : [];
  // One email ID per email: the next batch goes from the next ID.
  const ids = draft.accountIds.filter(ok).slice(0, 1);
  const accounts = ids.length ? await db.select({ id: sendingAccounts.id }).from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), inArray(sendingAccounts.id, ids))) : [];
  return { listId: list?.id ?? null, accountIds: accounts.map((a) => a.id) };
}

/** Creates a draft (no id) or saves changes to one that hasn't started sending. */
export async function saveDraft(workspaceId: string, id: string | null, input: unknown): Promise<Result> {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return { fields: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const draft = parsed.data;
  // "www.site.com" or "site.com/page" are meant as web links, so add the https:// people often leave out.
  if (draft.buttonUrl && !/^[a-z][a-z0-9+.-]*:/i.test(draft.buttonUrl) && /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(draft.buttonUrl)) draft.buttonUrl = `https://${draft.buttonUrl}`;
  if (draft.buttonUrl && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(draft.buttonUrl)) return { fields: { buttonUrl: "Enter a full link starting with https://" } };
  const { listId, accountIds } = await ownedIds(workspaceId, draft);
  // Campaigns are named after their subject unless a name is given.
  const values = { name: draft.name || nameFromSubject(draft.subject), listId: draft.toText.trim() ? null : listId, toText: draft.toText, subject: draft.subject, heading: draft.heading, body: draft.body, buttonText: draft.buttonText, buttonUrl: draft.buttonUrl, trackOpens: draft.trackOpens, trackClicks: draft.trackClicks, updatedAt: new Date() };

  return db.transaction(async (tx) => {
    let campaignId = id;
    if (id) {
      if (!ok(id)) return { error: "This campaign no longer exists." };
      const [row] = await tx.update(campaigns).set(values)
        .where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, id), inArray(campaigns.status, [...EDITABLE]))).returning({ id: campaigns.id });
      if (!row) return { error: "This campaign has already been sent or no longer exists, so it can’t be changed." };
    } else {
      [{ id: campaignId }] = await tx.insert(campaigns).values({ ...values, workspaceId }).returning({ id: campaigns.id }) as [{ id: string }];
    }
    await tx.delete(campaignAccounts).where(eq(campaignAccounts.campaignId, campaignId!));
    if (accountIds.length) await tx.insert(campaignAccounts).values(accountIds.map((accountId) => ({ campaignId: campaignId!, accountId })));
    return { id: campaignId!, done: "Draft saved." };
  });
}

/** Everything that must be true before a campaign can send. Returns problems in words. */
export async function launchProblems(workspaceId: string, id: string) {
  const c = await getCampaign(workspaceId, id);
  if (!c) return ["This campaign no longer exists."];
  const problems: string[] = [];
  if (!c.subject) problems.push("Write a subject line.");
  if (!c.body.trim()) problems.push("Write the message.");
  if (c.buttonText && !c.buttonUrl) problems.push("Add a link for the button, or remove the button text.");
  if (c.toText.trim() || !c.listId) {
    const { people } = parsePasted(c.toText);
    const { maxPaste: MAX_PASTE } = await systemSettings();
    if (!people.length) problems.push("Paste the email addresses to send to.");
    else if (people.length > MAX_PASTE) problems.push(`You can send to up to ${MAX_PASTE} people at a time. Remove ${people.length - MAX_PASTE} email addresses.`);
    else if (!(await sendable(workspaceId, people.map((p) => p.email))).length) problems.push("Everyone you pasted has already been emailed today, unsubscribed or bounced. Paste other people, or send to them again tomorrow.");
  } else {
    const [{ n }] = await db.select({ n: count() }).from(listMembers).innerJoin(contacts, eq(contacts.id, listMembers.contactId))
      .where(and(eq(listMembers.listId, c.listId), sql`not exists (select 1 from suppressions s where s.workspace_id = ${workspaceId} and s.email = ${contacts.email})`));
    const [{ fresh }] = n ? await db.select({ fresh: count() }).from(listMembers).innerJoin(contacts, eq(contacts.id, listMembers.contactId))
      .where(and(eq(listMembers.listId, c.listId), sql`not exists (select 1 from suppressions s where s.workspace_id = ${workspaceId} and s.email = ${contacts.email})`, sql`not ${emailedBefore(workspaceId, sql`${contacts.email}`)}`)) : [{ fresh: 0 }];
    if (!n) problems.push("The chosen list has nobody who can be emailed.");
    else if (!fresh) problems.push("Everyone on this list has already been emailed.");
  }
  const usable = c.accountIds.length ? await db.select({ id: sendingAccounts.id }).from(sendingAccounts).where(and(inArray(sendingAccounts.id, c.accountIds), eq(sendingAccounts.status, "active"))) : [];
  if (!usable.length) problems.push("Choose a connected email ID to send from.");

  const [ws] = await db.select({ postalAddress: workspaces.postalAddress, status: workspaces.status }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!ws.postalAddress.trim()) problems.push("Add your company’s postal address in Settings. The law requires it in every marketing email.");
  if (ws.status === "paused") problems.push("This workspace is paused by MailVayu. Contact support.");
  if (!(await canSend(workspaceId))) problems.push(NEEDS_PLAN);
  return problems;
}

/** Of these addresses, the ones that can get this email: not emailed yet today, not unsubscribed or bounced. */
async function sendable(workspaceId: string, emails: string[]) {
  if (!emails.length) return [];
  const rows = await db.execute<{ email: string }>(sql`
    select p.email from jsonb_array_elements_text(${JSON.stringify(emails)}::jsonb) as p(email)
    where not exists (select 1 from suppressions s where s.workspace_id = ${workspaceId} and s.email = p.email)
      and not ${emailedToday(workspaceId, sql`p.email`)}`);
  return rows.rows.map((r) => r.email);
}

/** Sends now (when is null) or at a future time. */
export async function launch(workspaceId: string, id: string, when: string | null): Promise<Result> {
  const problems = await launchProblems(workspaceId, id);
  if (problems.length) return { error: problems.join(" ") };
  if (!when) {
    const [{ room }] = (await db.execute<{ room: number }>(sql`select (${roomToday(id)}) as room`)).rows;
    if (!Number(room)) return { error: "This email ID has sent all its emails for today. Choose another email ID, or use Send later to send tomorrow." };
    const [c] = await db.select({ toText: campaigns.toText }).from(campaigns).where(eq(campaigns.id, id));
    if (c.toText.trim()) {
      const n = (await sendable(workspaceId, parsePasted(c.toText).people.map((p) => p.email))).length;
      if (n > Number(room)) return { error: `This email ID can send ${Number(room)} more ${Number(room) === 1 ? "email" : "emails"} today, and you pasted ${n} people. Remove ${n - Number(room)}, choose another email ID, or use Send later.` };
    }
  }
  let at = new Date();
  if (when) {
    at = new Date(when);
    if (Number.isNaN(at.getTime())) return { fields: { when: "Choose a date and time" } };
    if (at.getTime() < Date.now() - 60_000) return { fields: { when: "Choose a time in the future" } };
    if (at.getTime() > Date.now() + 366 * 86_400_000) return { fields: { when: "Choose a time within a year" } };
  }
  const [row] = await db.update(campaigns).set({ status: "scheduled", scheduledAt: at, updatedAt: new Date() })
    .where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, id), eq(campaigns.status, "draft"))).returning({ id: campaigns.id });
  if (!row) return { error: "This campaign was already scheduled or sent." };
  if (!when) await startDueCampaigns();
  if (!when) {
    const [{ n }] = await db.select({ n: count() }).from(campaignRecipients).where(eq(campaignRecipients.campaignId, id));
    const [c] = await db.select({ toText: campaigns.toText }).from(campaigns).where(eq(campaigns.id, id));
    const skipped = c.toText.trim() ? parsePasted(c.toText).people.length - n : 0;
    if (skipped > 0) return { id, done: `Campaign is sending to ${n} ${n === 1 ? "person" : "people"}. ${skipped} ${skipped === 1 ? "was" : "were"} skipped: already emailed today, unsubscribed or bounced.` };
  }
  return { id, done: when ? "Campaign scheduled." : "Campaign is sending." };
}

/** Pause, resume, cancel, or move a scheduled campaign back to draft. */
export async function changeStatus(workspaceId: string, id: unknown, action: "pause" | "resume" | "cancel" | "unschedule"): Promise<Result> {
  if (!ok(id)) return { error: "This campaign no longer exists." };
  const moves = { pause: [["sending"], "paused"], resume: [["paused"], "sending"], cancel: [["scheduled", "sending", "paused"], "cancelled"], unschedule: [["scheduled"], "draft"] } as const;
  const [from, to] = moves[action];
  // A campaign paused before it ever started (the MailVayu team can pause a scheduled one) goes back to waiting for
  // its time, so its recipients are still added when it starts; as "sending" it would finish at once with nobody sent.
  const status = action === "resume" ? sql`(case when ${campaigns.startedAt} is null then 'scheduled' else 'sending' end)::campaign_status` : to;
  const [row] = await db.update(campaigns).set({ status, updatedAt: new Date(), ...(to === "cancelled" ? { completedAt: new Date() } : {}) })
    .where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, id), inArray(campaigns.status, [...from]))).returning({ id: campaigns.id, status: campaigns.status });
  if (!row) return { error: "The campaign’s status changed in the meantime. Refresh the page." };
  if (to === "cancelled") await db.update(campaignRecipients).set({ status: "skipped", lastError: "Campaign cancelled" }).where(and(eq(campaignRecipients.campaignId, id), eq(campaignRecipients.status, "pending")));
  if (row.status === "scheduled") {
    // Its time may already have passed: then it starts now.
    await startDueCampaigns();
    const [now] = await db.select({ status: campaigns.status }).from(campaigns).where(eq(campaigns.id, id));
    return { done: now?.status === "scheduled" ? "Resumed. It starts at its scheduled time." : "Sending resumed." };
  }
  return { done: { pause: "Campaign paused.", resume: "Sending resumed.", cancel: "Campaign cancelled. Nobody else will get it.", unschedule: "Back to draft." }[action] };
}

/**
 * "Send again": a new draft with the same subject, message, list, email IDs and files, to change and send.
 * Nothing is sent until it's launched. Only email IDs and files of this workspace are copied.
 */
export async function copyCampaign(workspaceId: string, id: unknown): Promise<Result> {
  if (!ok(id)) return { error: "This campaign no longer exists." };
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(campaigns).where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, id)));
    if (!c) return { error: "This campaign no longer exists." };
    const [copy] = await tx.insert(campaigns).values({
      workspaceId, name: nameFromSubject(c.subject), listId: c.listId, toText: c.toText, subject: c.subject, heading: c.heading, body: c.body,
      buttonText: c.buttonText, buttonUrl: c.buttonUrl, trackOpens: c.trackOpens, trackClicks: c.trackClicks,
    }).returning({ id: campaigns.id });
    await tx.execute(sql`
      insert into campaign_accounts (campaign_id, account_id)
      select ${copy.id}, ca.account_id from campaign_accounts ca
      join sending_accounts a on a.id = ca.account_id and a.workspace_id = ${workspaceId}
      where ca.campaign_id = ${c.id}`);
    await tx.execute(sql`
      insert into campaign_files (workspace_id, campaign_id, filename, content_type, size, data)
      select ${workspaceId}, ${copy.id}, filename, content_type, size, data from campaign_files
      where campaign_id = ${c.id} and workspace_id = ${workspaceId}`);
    return { id: copy.id, done: "This is a copy as a new draft. Change anything you like, then press Send." };
  });
}

export async function deleteCampaign(workspaceId: string, id: unknown) {
  if (!ok(id)) return false;
  const rows = await db.delete(campaigns).where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, id), inArray(campaigns.status, ["draft", "completed", "cancelled"]))).returning({ id: campaigns.id });
  return rows.length > 0;
}

/** Sends the current draft to one address, with the first list member's details filled in. */
export async function sendTest(workspaceId: string, id: string, to: unknown): Promise<Result> {
  const address = z.string().trim().toLowerCase().max(254).pipe(z.email()).safeParse(to);
  if (!address.success) return { fields: { to: "Enter a valid email address" } };
  const c = await getCampaign(workspaceId, id);
  if (!c) return { error: "This campaign no longer exists." };
  if (!c.subject || !c.body.trim()) return { error: "Write a subject and message first." };
  const [account] = c.accountIds.length ? await db.select().from(sendingAccounts).where(and(inArray(sendingAccounts.id, c.accountIds), eq(sendingAccounts.status, "active"))).limit(1) : [];
  if (!account) return { error: "Choose a connected email ID to send the test from." };
  if (!canSendThrough(account.smtpHost)) return { error: "Sending through real mail servers is switched off on this computer, so nothing was sent. Set ALLOW_REAL_EMAIL=true in backend/.env to send for real." };
  if (!(await allow("testSend", workspaceId))) return { error: "You’ve sent a lot of test emails. Wait a while, then try again." };
  const pasted = parsePasted(c.toText).people[0];
  const [sample] = pasted ? [pasted] : c.listId ? await db.select({ email: contacts.email, firstName: contacts.firstName, lastName: contacts.lastName, company: contacts.company })
    .from(listMembers).innerJoin(contacts, eq(contacts.id, listMembers.contactId)).where(eq(listMembers.listId, c.listId)).limit(1) : [];
  const [ws] = await db.select({ postalAddress: workspaces.postalAddress }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const person = { id: "00000000-0000-0000-0000-000000000000", email: sample?.email ?? address.data, firstName: sample?.firstName ?? "", lastName: sample?.lastName ?? "", company: sample?.company ?? "" };
  const mail = renderEmail(c, person, { postalAddress: ws.postalAddress || "Your postal address goes here", fromName: account.fromName, test: true });
  const server = await checkMailServer(account.smtpHost, account.smtpPort, "smtp");
  if (server.error) return { error: `SMTP: ${server.error}` };
  try {
    await (await smtpTransport({ ...account, password: decrypt(account.passwordEnc) } as Settings, server.address!)).sendMail({
      from: { name: account.fromName, address: account.email }, to: address.data, subject: mail.subject, html: mail.html, text: mail.text,
      attachments: await campaignAttachments(c.id),
    });
  } catch (e) {
    return { error: explain("SMTP", account.smtpHost, account.smtpPort, e, account.provider) };
  }
  return { done: `Test sent to ${address.data} from ${account.email}${sample ? `, filled in with ${sample.email}’s details` : ""}.` };
}

/* ---------- attachments ---------- */

async function fileList(workspaceId: string, campaignId: string): Promise<FileInfo[]> {
  return db.select({ id: campaignFiles.id, filename: campaignFiles.filename, contentType: campaignFiles.contentType, size: campaignFiles.size })
    .from(campaignFiles).where(and(eq(campaignFiles.workspaceId, workspaceId), eq(campaignFiles.campaignId, campaignId))).orderBy(asc(campaignFiles.createdAt));
}

/** Adds files to a campaign that hasn't started sending. Every email of the campaign carries them. */
export async function addCampaignFiles(workspaceId: string, campaignId: unknown, uploads: unknown): Promise<Result & { files?: FileInfo[] }> {
  if (!ok(campaignId)) return { error: "This campaign no longer exists." };
  const problem = await db.transaction(async (tx) => {
    // Locked, so two uploads at once can't go over the limits together.
    const [c] = await tx.select({ status: campaigns.status }).from(campaigns).where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, campaignId))).for("update");
    if (!c) return "This campaign no longer exists.";
    if (!(EDITABLE as readonly string[]).includes(c.status)) return "This campaign has already been sent, so its files can’t be changed.";
    const [had] = await tx.select({ count: count(), size: sql<number>`coalesce(sum(${campaignFiles.size}), 0)::int` }).from(campaignFiles).where(eq(campaignFiles.campaignId, campaignId));
    const read = await readFiles(uploads, { count: had.count, size: had.size });
    if (!read.files) return read.error;
    if (read.files.length) await tx.insert(campaignFiles).values(read.files.map((f) => ({ workspaceId, campaignId, filename: f.filename, contentType: f.contentType, size: f.content.length, data: f.content })));
    await tx.update(campaigns).set({ updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
    return null;
  });
  return problem ? { error: problem } : { done: "Attached.", files: await fileList(workspaceId, campaignId) };
}

export async function removeCampaignFile(workspaceId: string, campaignId: unknown, fileId: unknown): Promise<Result & { files?: FileInfo[] }> {
  if (!ok(campaignId) || !ok(fileId)) return { error: "This file was already removed." };
  const [c] = await db.select({ status: campaigns.status }).from(campaigns).where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.id, campaignId)));
  if (!c) return { error: "This campaign no longer exists." };
  if (!(EDITABLE as readonly string[]).includes(c.status)) return { error: "This campaign has already been sent, so its files can’t be changed." };
  await db.delete(campaignFiles).where(and(eq(campaignFiles.workspaceId, workspaceId), eq(campaignFiles.campaignId, campaignId), eq(campaignFiles.id, fileId)));
  return { done: "Removed.", files: await fileList(workspaceId, campaignId) };
}

/* ---------- workspace settings ---------- */

export async function getSettings(workspaceId: string) {
  const [ws] = await db.select({ name: workspaces.name, postalAddress: workspaces.postalAddress }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return ws;
}

export async function saveSettings(workspaceId: string, input: Record<string, unknown>): Promise<Result> {
  const parsed = z.object({
    name: z.string().trim().min(1, "Enter a workspace name").max(80, "Use 80 characters or fewer"),
    postalAddress: z.string().trim().min(10, "Enter your full postal address").max(300, "Use 300 characters or fewer"),
  }).safeParse(input);
  if (!parsed.success) return { fields: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  await db.update(workspaces).set(parsed.data).where(eq(workspaces.id, workspaceId));
  return { done: "Settings saved." };
}

/* ---------- public links in emails ---------- */

async function recipientFor(token: string) {
  const id = readToken(token);
  if (!id) return null;
  const [r] = await db.select({ id: campaignRecipients.id, workspaceId: campaignRecipients.workspaceId, campaignId: campaignRecipients.campaignId, email: campaignRecipients.email, openedAt: campaignRecipients.openedAt, clickedAt: campaignRecipients.clickedAt, unsubscribedAt: campaignRecipients.unsubscribedAt })
    .from(campaignRecipients).where(eq(campaignRecipients.id, id));
  return r ?? null;
}

/** What the unsubscribe page shows before the person confirms. */
export async function unsubscribeInfo(token: string) {
  const r = await recipientFor(token);
  if (!r) return null;
  const [ws] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, r.workspaceId));
  const [blocked] = await db.select({ reason: suppressions.reason }).from(suppressions).where(and(eq(suppressions.workspaceId, r.workspaceId), eq(suppressions.email, r.email)));
  return { email: r.email, sender: ws.name, done: Boolean(blocked) };
}

/** Adds the address to the sender's unsubscribe list. Safe to call more than once. */
export async function unsubscribe(token: string) {
  const r = await recipientFor(token);
  if (!r) return false;
  await db.insert(suppressions).values({ workspaceId: r.workspaceId, email: r.email, reason: "unsubscribed" })
    .onConflictDoUpdate({ target: [suppressions.workspaceId, suppressions.email], set: { reason: "unsubscribed" } });
  if (!r.unsubscribedAt) {
    await db.update(campaignRecipients).set({ unsubscribedAt: new Date() }).where(eq(campaignRecipients.id, r.id));
    await db.insert(events).values({ workspaceId: r.workspaceId, campaignId: r.campaignId, recipientId: r.id, type: "unsubscribe" });
  }
  // Anything still queued for this person in other campaigns is skipped.
  await db.update(campaignRecipients).set({ status: "skipped", lastError: "Unsubscribed" })
    .where(and(eq(campaignRecipients.workspaceId, r.workspaceId), eq(campaignRecipients.email, r.email), eq(campaignRecipients.status, "pending")));
  return true;
}

export async function recordOpen(token: string) {
  const r = await recipientFor(token);
  if (!r) return;
  if (!r.openedAt) await db.update(campaignRecipients).set({ openedAt: new Date() }).where(eq(campaignRecipients.id, r.id));
  await db.insert(events).values({ workspaceId: r.workspaceId, campaignId: r.campaignId, recipientId: r.id, type: "open" });
}

/** Returns where to send the person, or null when the link isn't one MailVayu signed. */
export async function recordClick(token: string, url: string, mac: string) {
  if (!checkClick(token, url, mac)) return null;
  const r = await recipientFor(token);
  if (r) {
    const now = new Date();
    await db.update(campaignRecipients).set({ clickedAt: r.clickedAt ?? now, openedAt: r.openedAt ?? now }).where(eq(campaignRecipients.id, r.id));
    await db.insert(events).values({ workspaceId: r.workspaceId, campaignId: r.campaignId, recipientId: r.id, type: "click", url: url.slice(0, 2000) });
  }
  return url;
}
