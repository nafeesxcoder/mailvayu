// The sending worker. Run it as its own process ("npm run worker"); "npm run services" also runs one locally.
//
// Each tick it starts campaigns that are due, then sends a few emails. Rules it keeps:
// - A recipient row is marked "sending" before the email goes out and is never retried after that state,
//   so a crash can't send the same campaign to someone twice.
// - Each email ID sends at most its daily limit per day (counted in SEND_TIMEZONE) and waits
//   SEND_INTERVAL_SECONDS between emails.
// - Suppressed addresses are checked again right before sending.
// - A person keeps getting mail from the same ID they got it from before, when that ID has room.
import { and, eq, lt, sql, type SQL } from "drizzle-orm";
import { smtpTransport, explain, canSendThrough, warmupLimit, type Settings } from "../accounts/index.ts";
import { checkMailServer } from "../accounts/network.ts";
import { db } from "../db/index.ts";
import { campaignRecipients, campaigns, events, heartbeats, sendingAccounts, suppressions, workspaces } from "../db/schema.ts";
import { campaignAttachments, type Attachment } from "../files.ts";
import { decrypt } from "../secrets.ts";
import { syncDueMailboxes } from "../inbox/index.ts";
import { renderEmail } from "./render.ts";
import { MAX_PASTE, parsePasted } from "../campaigns/paste.ts";

const TZ = () => process.env.SEND_TIMEZONE || "Asia/Kolkata";
const INTERVAL = () => Number(process.env.SEND_INTERVAL_SECONDS ?? 20);
const PER_TICK = 10;
const MAX_ATTEMPTS = 5;

const today = sql`(now() at time zone ${TZ()})::date`;

/** True when this address has had, or is about to get, an email from any campaign in the workspace. */
/** True when this address got, or is about to get, an email from the workspace today: one email a day per person. */
export const emailedToday = (workspaceId: string, email: SQL) =>
  sql`exists (select 1 from campaign_recipients r where r.workspace_id = ${workspaceId} and r.email = ${email} and (r.status in ('sending', 'pending') or (r.status = 'sent' and (r.sent_at at time zone ${TZ()})::date = ${today})))`;

export const emailedBefore = (workspaceId: string, email: SQL) =>
  sql`exists (select 1 from campaign_recipients r where r.workspace_id = ${workspaceId} and r.email = ${email} and r.status in ('sent', 'sending', 'pending'))`;

/** How many more emails a campaign's active email IDs can send today. */
export const roomToday = (campaignId: string) => sql`
  select coalesce(sum(greatest(0, ${warmupLimit("a")} - coalesce(d.sent, 0))), 0)::int
  from campaign_accounts ca
  join sending_accounts a on a.id = ca.account_id and a.status = 'active'
  left join account_daily d on d.account_id = a.id and d.day = ${today}
  where ca.campaign_id = ${campaignId}`;

/** Moves due scheduled campaigns to "sending" and queues their recipients, in one transaction each. */
export async function startDueCampaigns() {
  const due = await db.select({ id: campaigns.id }).from(campaigns)
    .where(and(eq(campaigns.status, "scheduled"), lt(campaigns.scheduledAt, sql`now() + interval '1 second'`)));
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const [c] = await tx.update(campaigns).set({ status: "sending", startedAt: new Date() })
        .where(and(eq(campaigns.id, id), eq(campaigns.status, "scheduled"))).returning({ id: campaigns.id, workspaceId: campaigns.workspaceId, listId: campaigns.listId, toText: campaigns.toText });
      if (!c) return;
      if (c.toText.trim()) {
        // Pasted people, in the order they were pasted (claim() sends by position), skipping anyone already emailed
        // today, unsubscribed or bounced. The next day they can be emailed again.
        await tx.execute(sql`
          insert into campaign_recipients (workspace_id, campaign_id, email, first_name, last_name, company, position)
          select ${c.workspaceId}, ${c.id}, p.email, p."firstName", p."lastName", p.company, p.n
          from jsonb_to_recordset(${JSON.stringify(parsePasted(c.toText).people.slice(0, MAX_PASTE).map((x, n) => ({ ...x, n })))}::jsonb)
            as p(email text, "firstName" text, "lastName" text, company text, n int)
          where not exists (select 1 from suppressions s where s.workspace_id = ${c.workspaceId} and s.email = p.email)
            and not ${emailedToday(c.workspaceId, sql`p.email`)}
          order by p.n
          limit (${roomToday(c.id)})
          on conflict do nothing`);
        return;
      }
      if (!c.listId) return;
      // The next people on the list, top to bottom in the order the Contacts page shows them, who have never been emailed and
      // aren't suppressed: as many as the campaign's email IDs can still send today. The next campaign picks up
      // where this one stopped, so each email ID takes its own batch.
      await tx.execute(sql`
        insert into campaign_recipients (workspace_id, campaign_id, contact_id, email, first_name, last_name, company)
        select ${c.workspaceId}, ${c.id}, ct.id, ct.email, ct.first_name, ct.last_name, ct.company
        from list_members m join contacts ct on ct.id = m.contact_id
        where m.list_id = ${c.listId} and m.workspace_id = ${c.workspaceId}
          and not exists (select 1 from suppressions s where s.workspace_id = ${c.workspaceId} and s.email = ct.email)
          and not ${emailedBefore(c.workspaceId, sql`ct.email`)}
        order by ct.created_at, ct.email
        limit (${roomToday(c.id)})
        on conflict do nothing`);
    });
  }
}

/** Marks campaigns finished when nothing is left to send. */
export async function finishCampaigns() {
  await db.execute(sql`
    update campaigns c set status = 'completed', completed_at = now()
    where c.status = 'sending' and not exists (
      select 1 from campaign_recipients r where r.campaign_id = c.id and r.status in ('pending', 'sending'))`);
}

/** Rows stuck in "sending" (the worker stopped mid-send) are marked failed, never resent. */
export async function failStuckSends() {
  await db.update(campaignRecipients).set({ status: "failed", lastError: "The sender stopped while sending. It may or may not have arrived, so it wasn’t sent again." })
    .where(and(eq(campaignRecipients.status, "sending"), lt(campaignRecipients.nextAttemptAt, sql`now() - interval '15 minutes'`)));
}

type Claimed = {
  recipient: { id: string; workspaceId: string; campaignId: string; email: string; firstName: string; lastName: string; company: string; attempts: number };
  account: typeof sendingAccounts.$inferSelect;
};

/** Picks one recipient and an email ID with room for it, reserves a daily slot and marks the row "sending". */
async function claim(): Promise<Claimed | null | "idle"> {
  return db.transaction(async (tx) => {
    const candidates = await tx.execute<{ id: string; workspace_id: string; campaign_id: string; email: string; first_name: string; last_name: string; company: string; attempts: number }>(sql`
      select r.id, r.workspace_id, r.campaign_id, r.email, r.first_name, r.last_name, r.company, r.attempts
      from campaign_recipients r
      join campaigns c on c.id = r.campaign_id and c.status = 'sending'
      left join contacts ct on ct.id = r.contact_id
      join workspaces w on w.id = r.workspace_id and w.status = 'active'
        and (w.billing_status in ('active', 'manual') or (w.billing_status = 'trialing' and (w.trial_ends_at is null or w.trial_ends_at > now() - interval '1 day')))
      where r.status = 'pending' and r.next_attempt_at <= now()
      -- Top to bottom: the order people have on the Contacts page (and in the file they came from), or were pasted in.
      order by r.next_attempt_at, ct.created_at nulls last, r.position, r.email
      limit 25
      for update of r skip locked`);
    if (!candidates.rows.length) return "idle";

    for (const r of candidates.rows) {
      // Someone may have unsubscribed after the campaign was queued.
      const [blocked] = await tx.select({ e: suppressions.email }).from(suppressions).where(and(eq(suppressions.workspaceId, r.workspace_id), eq(suppressions.email, r.email)));
      if (blocked) {
        await tx.update(campaignRecipients).set({ status: "skipped", lastError: "On the unsubscribe list" }).where(eq(campaignRecipients.id, r.id));
        continue;
      }
      const accounts = await tx.execute<{ id: string; smtp_host: string }>(sql`
        select a.id, a.smtp_host
        from campaign_accounts ca
        join sending_accounts a on a.id = ca.account_id and a.workspace_id = ${r.workspace_id}
        left join account_daily d on d.account_id = a.id and d.day = ${today}
        where ca.campaign_id = ${r.campaign_id} and a.status = 'active'
          and (a.next_send_at is null or a.next_send_at <= now())
          and coalesce(d.sent, 0) < ${warmupLimit("a")}
        order by (a.id = (
            select r2.account_id from campaign_recipients r2
            where r2.workspace_id = ${r.workspace_id} and r2.email = ${r.email} and r2.status = 'sent'
            order by r2.sent_at desc limit 1)) desc nulls last,
          coalesce(d.sent, 0), a.id
        for update of a skip locked`);
      const usable = accounts.rows.find((a) => canSendThrough(a.smtp_host));
      if (!usable) continue;

      // Reserve today's slot; the condition keeps the count at or under the limit even with several workers.
      const reserved = await tx.execute(sql`
        insert into account_daily (account_id, day, sent) values (${usable.id}, ${today}, 1)
        on conflict (account_id, day) do update set sent = account_daily.sent + 1
        where account_daily.sent < (select ${warmupLimit("s")} from sending_accounts s where s.id = ${usable.id})
        returning sent`);
      if (!reserved.rows.length) continue;
      await tx.update(sendingAccounts).set({ nextSendAt: sql`now() + make_interval(secs => ${INTERVAL()})` }).where(eq(sendingAccounts.id, usable.id));
      await tx.update(campaignRecipients).set({ status: "sending", accountId: usable.id, attempts: sql`${campaignRecipients.attempts} + 1`, nextAttemptAt: sql`now()` }).where(eq(campaignRecipients.id, r.id));
      const [account] = await tx.select().from(sendingAccounts).where(eq(sendingAccounts.id, usable.id));
      return {
        recipient: { id: r.id, workspaceId: r.workspace_id, campaignId: r.campaign_id, email: r.email, firstName: r.first_name, lastName: r.last_name, company: r.company, attempts: r.attempts + 1 },
        account,
      };
    }
    return null;
  });
}

// A campaign's files are the same for every email and can't change once it sends, so they're read once a minute.
const fileCache = new Map<string, { at: number; files: Attachment[] }>();
async function attachmentsFor(campaignId: string) {
  const hit = fileCache.get(campaignId);
  if (hit && Date.now() - hit.at < 60_000) return hit.files;
  const files = await campaignAttachments(campaignId);
  fileCache.set(campaignId, { at: Date.now(), files });
  if (fileCache.size > 20) fileCache.delete(fileCache.keys().next().value!);
  return files;
}

async function refundSlot(accountId: string) {
  await db.execute(sql`update account_daily set sent = greatest(sent - 1, 0) where account_id = ${accountId} and day = ${today}`);
}

/** Sends one claimed email and records what happened. */
async function deliver({ recipient: r, account }: Claimed) {
  const [c] = await db.select().from(campaigns).where(eq(campaigns.id, r.campaignId));
  const [ws] = await db.select({ postalAddress: workspaces.postalAddress }).from(workspaces).where(eq(workspaces.id, r.workspaceId));
  const settings = { ...account, password: decrypt(account.passwordEnc) } as Settings;
  const mail = renderEmail(c, r, { postalAddress: ws.postalAddress, fromName: account.fromName });
  const domain = account.email.split("@")[1] ?? "mailvayu.local";
  const messageId = `<${r.id}@${domain}>`;

  try {
    const server = await checkMailServer(account.smtpHost, account.smtpPort, "smtp");
    if (server.error) throw Object.assign(new Error(server.error), { code: "ECONNECTION" });
    await (await smtpTransport(settings, server.address!)).sendMail({
      from: { name: account.fromName, address: account.email }, to: r.email, subject: mail.subject, html: mail.html, text: mail.text,
      headers: mail.headers, messageId, attachments: await attachmentsFor(c.id),
    });
  } catch (e) {
    const err = e as { code?: string; responseCode?: number; message?: string };
    // A network hiccup (timeout, dropped connection) says nothing about the email ID itself: rest the ID for
    // 10 minutes and try this person again later, instead of switching the ID off until someone fixes it.
    const network = err.code === "ECONNECTION" || err.code === "ETIMEDOUT" || err.code === "ESOCKET" || err.code === "EDNS";
    if (network) {
      await refundSlot(account.id);
      await db.update(sendingAccounts).set({ nextSendAt: sql`now() + interval '10 minutes'` }).where(eq(sendingAccounts.id, account.id));
      const retry = r.attempts < MAX_ATTEMPTS;
      await db.update(campaignRecipients).set({ status: retry ? "pending" : "failed", nextAttemptAt: sql`now() + interval '10 minutes'`, lastError: explain("SMTP", account.smtpHost, account.smtpPort, e, account.provider) }).where(eq(campaignRecipients.id, r.id));
      return;
    }
    if (err.code === "EAUTH") {
      // The email ID itself is broken: stop using it, give the slot back and let another ID take this person.
      await db.update(sendingAccounts).set({ status: "error", lastError: explain("SMTP", account.smtpHost, account.smtpPort, e, account.provider), checkedAt: new Date() }).where(eq(sendingAccounts.id, account.id));
      await refundSlot(account.id);
      // The failed try was the email ID's fault, so it doesn't count against this person's retries.
      await db.update(campaignRecipients).set({ status: "pending", attempts: sql`greatest(${campaignRecipients.attempts} - 1, 0)`, nextAttemptAt: sql`now() + interval '1 minute'`, lastError: "Its email ID stopped working; trying another." }).where(eq(campaignRecipients.id, r.id));
      return;
    }
    // 5xx means the address is refused for good. 4xx (even at the recipient step) means try again later.
    const code = err.responseCode ?? 0;
    const permanent = code >= 500 || (err.code === "EENVELOPE" && !(code >= 400 && code < 500));
    if (permanent) {
      // The receiving server refused this address: treat it as a bounce and never email it again.
      await db.update(campaignRecipients).set({ status: "failed", bouncedAt: new Date(), lastError: String(err.message ?? "Rejected").slice(0, 300) }).where(eq(campaignRecipients.id, r.id));
      await db.insert(suppressions).values({ workspaceId: r.workspaceId, email: r.email, reason: "bounced" }).onConflictDoNothing();
      await db.insert(events).values({ workspaceId: r.workspaceId, campaignId: r.campaignId, recipientId: r.id, type: "bounce" });
      return;
    }
    // Temporary problem (busy server, 4xx): try again later with growing waits.
    const retry = r.attempts < MAX_ATTEMPTS;
    await refundSlot(account.id);
    await db.update(campaignRecipients).set({
      status: retry ? "pending" : "failed", lastError: String(err.message ?? "Temporary error").slice(0, 300),
      nextAttemptAt: sql`now() + make_interval(mins => ${2 ** r.attempts})`,
    }).where(eq(campaignRecipients.id, r.id));
    return;
  }
  await db.update(campaignRecipients).set({ status: "sent", sentAt: new Date(), messageId, lastError: null }).where(eq(campaignRecipients.id, r.id));
  await db.insert(events).values({ workspaceId: r.workspaceId, campaignId: r.campaignId, recipientId: r.id, type: "sent" });
}

/** One round of work. Returns how many emails it tried to send. */
export async function tick() {
  await db.insert(heartbeats).values({ name: "worker", at: new Date() }).onConflictDoUpdate({ target: heartbeats.name, set: { at: new Date() } });
  await startDueCampaigns();
  await failStuckSends();
  let tried = 0;
  for (; tried < PER_TICK; tried++) {
    const job = await claim();
    if (job === "idle" || job === null) break;
    await deliver(job);
  }
  await finishCampaigns();
  // Read replies, bounces and spam from email IDs with IMAP, a few at a time.
  await syncDueMailboxes().catch(() => 0);
  return tried;
}

/** Runs tick() forever. Errors are logged by code only and the loop carries on. */
export function startWorker({ everyMs = 2000, log = true } = {}) {
  let stopped = false, running: Promise<unknown> = Promise.resolve();
  const loop = async () => {
    while (!stopped) {
      running = tick().catch((e) => { if (log) console.error("Sending worker:", (e as { code?: string }).code ?? (e as Error).name ?? "error"); return 0; });
      const n = await running;
      if (!n) await new Promise((r) => setTimeout(r, everyMs));
    }
  };
  void loop();
  return async () => { stopped = true; await running; };
}

