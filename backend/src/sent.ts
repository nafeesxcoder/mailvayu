// The Sent folder: every email the workspace sent, newest first. Campaign emails come from campaign_recipients,
// replies and new emails written in the inbox come from inbox_messages. Workspace-scoped like everything else.
import { and, eq, sql } from "drizzle-orm";
import * as z from "zod";
import { db } from "./db/index.ts";
import { campaignRecipients, campaigns, inboxMessages, sendingAccounts, workspaces } from "./db/schema.ts";
import { personalise, renderEmail } from "./sending/render.ts";

export const SENT_PAGE = 50;

export type SentRow = {
  kind: "campaign" | "direct"; id: string; to: string; subject: string; from: string; accountId: string; sentAt: Date;
  campaign: string | null; campaignId: string | null;
  opened: boolean; clicked: boolean; replied: boolean; bounced: boolean; unsubscribed: boolean; failed: boolean;
};

/** `replied` true lists only emails that got a reply, false only those still waiting for one. */
export async function listSent(workspaceId: string, opts: { q?: string; accountId?: string; campaignId?: string; page?: number; replied?: boolean }) {
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const account = opts.accountId && z.uuid().safeParse(opts.accountId).success ? opts.accountId : null;
  const campaign = opts.campaignId && z.uuid().safeParse(opts.campaignId).success ? opts.campaignId : null;
  const like = opts.q?.trim() ? `%${opts.q.trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const rows = await db.execute<{
    kind: "campaign" | "direct"; id: string; to: string; subject: string; first_name: string; last_name: string; company: string;
    from: string; account_id: string; sent_at: Date; campaign: string | null; campaign_id: string | null;
    opened: boolean; clicked: boolean; replied: boolean; bounced: boolean; unsubscribed: boolean; failed: boolean;
  }>(sql`
    select * from (
      select 'campaign' as kind, r.id, r.email as "to", c.subject, r.first_name, r.last_name, r.company, a.email as "from", a.id as account_id,
        coalesce(r.sent_at, r.next_attempt_at) as sent_at, c.name as campaign, c.id as campaign_id,
        r.opened_at is not null as opened, r.clicked_at is not null as clicked, r.replied_at is not null as replied,
        r.bounced_at is not null as bounced, r.unsubscribed_at is not null as unsubscribed, r.status = 'failed' as failed
      from campaign_recipients r
      join campaigns c on c.id = r.campaign_id
      join sending_accounts a on a.id = r.account_id
      where r.workspace_id = ${workspaceId} and (r.sent_at is not null or r.status = 'failed')
      union all
      select 'direct', m.id, m.to_email, m.subject, '', '', '', a.email, a.id, m.sent_at, null, null,
        false, false,
        exists (select 1 from inbox_messages x where x.account_id = m.account_id and x.counterpart = m.counterpart and x.folder <> 'sent' and x.sent_at > m.sent_at),
        false, false, false
      from inbox_messages m join sending_accounts a on a.id = m.account_id
      where m.workspace_id = ${workspaceId} and m.folder = 'sent'
    ) s
    where true
      ${account ? sql`and s.account_id = ${account}` : sql``}
      ${campaign ? sql`and s.campaign_id = ${campaign}` : sql``}
      ${like ? sql`and (s."to" ilike ${like} or s.subject ilike ${like} or s.campaign ilike ${like})` : sql``}
      ${opts.replied === true ? sql`and s.replied` : opts.replied === false ? sql`and not s.replied and not s.failed and not s.bounced` : sql``}
    order by s.sent_at desc
    limit ${SENT_PAGE + 1} offset ${(page - 1) * SENT_PAGE}`);
  const list: SentRow[] = rows.rows.map((r) => ({
    kind: r.kind, id: r.id, to: r.to, from: r.from, accountId: r.account_id, sentAt: new Date(r.sent_at), campaign: r.campaign, campaignId: r.campaign_id,
    // Show the subject each person actually got, with their name filled in.
    subject: r.kind === "campaign" ? personalise(r.subject, { email: r.to, firstName: r.first_name, lastName: r.last_name, company: r.company }) : r.subject,
    opened: r.opened, clicked: r.clicked, replied: r.replied, bounced: r.bounced, unsubscribed: r.unsubscribed, failed: r.failed,
  }));
  return { rows: list.slice(0, SENT_PAGE), page, hasMore: list.length > SENT_PAGE };
}

/** One sent email as the person received it, plus what happened to it. */
export async function sentDetail(workspaceId: string, kind: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  if (kind === "campaign") {
    const [r] = await db.select().from(campaignRecipients).where(and(eq(campaignRecipients.workspaceId, workspaceId), eq(campaignRecipients.id, id)));
    if (!r || !r.accountId) return null;
    const [[c], [a], [w]] = await Promise.all([
      db.select().from(campaigns).where(eq(campaigns.id, r.campaignId)),
      db.select({ email: sendingAccounts.email, fromName: sendingAccounts.fromName }).from(sendingAccounts).where(eq(sendingAccounts.id, r.accountId)),
      db.select({ postalAddress: workspaces.postalAddress }).from(workspaces).where(eq(workspaces.id, workspaceId)),
    ]);
    const mail = renderEmail(c, r, { postalAddress: w.postalAddress, fromName: a.fromName, preview: true });
    return {
      kind, to: r.email, from: `${a.fromName} <${a.email}>`, accountId: r.accountId, subject: mail.subject, html: mail.html, text: null as string | null,
      sentAt: r.sentAt, campaign: { id: c.id, name: c.name }, error: r.status === "failed" ? r.lastError : null,
      timeline: ([["Sent", r.sentAt], ["Opened", r.openedAt], ["Clicked", r.clickedAt], ["Replied", r.repliedAt], ["Bounced", r.bouncedAt], ["Unsubscribed", r.unsubscribedAt]] as const)
        .filter(([, at]) => at).map(([label, at]) => ({ label, at: at! })),
      conversation: `${r.accountId}:${r.email}`,
    };
  }
  const [m] = await db.select().from(inboxMessages).where(and(eq(inboxMessages.workspaceId, workspaceId), eq(inboxMessages.id, id), eq(inboxMessages.folder, "sent")));
  if (!m) return null;
  // The first email from the person after this one is their reply.
  const [answer] = await db.select({ at: inboxMessages.sentAt }).from(inboxMessages)
    .where(and(eq(inboxMessages.accountId, m.accountId), eq(inboxMessages.counterpart, m.counterpart), sql`${inboxMessages.folder} <> 'sent'`, sql`${inboxMessages.sentAt} > ${m.sentAt}`))
    .orderBy(inboxMessages.sentAt).limit(1);
  return {
    kind, to: m.toEmail, from: `${m.fromName} <${m.fromEmail}>`, accountId: m.accountId, subject: m.subject, html: null as string | null, text: m.text,
    sentAt: m.sentAt, campaign: null, error: null, conversation: `${m.accountId}:${m.counterpart}`,
    timeline: [{ label: "Sent", at: m.sentAt }, ...(answer ? [{ label: "Replied", at: answer.at }] : [])],
  };
}
