// The sending worker. Run it as its own process ("npm run worker"); "npm run services" also runs one locally.
//
// It starts campaigns that are due and sends emails from several email IDs at once; inboxes are read in a loop of
// their own. How fast, and whether at all, is set on the admin System page (see system.ts). Rules it keeps:
// - A recipient row is marked "sending" before the email goes out and is never retried after that state,
//   so a crash can't send the same campaign to someone twice.
// - Each email ID sends at most its daily limit per day (counted in SEND_TIMEZONE) and waits
//   the admin's gap (SEND_INTERVAL_SECONDS until one is set) between emails.
// - Suppressed addresses are checked again right before sending.
import { and, eq, lt, sql, type SQL } from "drizzle-orm";
import { smtpTransport, explain, canSendThrough, warmupLimit, type Settings } from "../accounts/index.ts";
import { checkMailServer } from "../accounts/network.ts";
import { db } from "../db/index.ts";
import { campaignRecipients, campaigns, events, heartbeats, sendingAccounts, suppressions, workspaces } from "../db/schema.ts";
import { campaignAttachments, type Attachment } from "../files.ts";
import { decrypt } from "../secrets.ts";
import { syncDueMailboxes } from "../inbox/index.ts";
import { renderEmail } from "./render.ts";
import { parsePasted } from "../campaigns/paste.ts";
import { cleanUp, systemSettings } from "../system.ts";
import { hostname } from "node:os";

const TZ = () => process.env.SEND_TIMEZONE || "Asia/Kolkata";
const PER_TICK = 10;
/** This worker's name on the admin System page: the server and process. */
const WORKER_ID = `${hostname()}:${process.pid}`;
const MAX_ATTEMPTS = 5;

const today = sql`(now() at time zone ${TZ()})::date`;

/**
 * True when this address got, or is about to get, an email from the workspace today: one email a day per person.
 * Always false when an admin has turned that rule off (System settings, for testing with few addresses).
 */
export const emailedToday = (workspaceId: string, email: SQL, oncePerDay = true) => !oncePerDay ? sql`false` :
  sql`exists (select 1 from campaign_recipients r where r.workspace_id = ${workspaceId} and r.email = ${email} and (r.status in ('sending', 'pending') or (r.status = 'sent' and (r.sent_at at time zone ${TZ()})::date = ${today})))`;

/** True when this address has had, or is about to get, an email from any campaign in the workspace. */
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
        const { maxPaste, oncePerDay } = await systemSettings();
        // Pasted people, in the order they were pasted (claim() sends by position), skipping anyone already emailed
        // today, unsubscribed or bounced. The next day they can be emailed again.
        await tx.execute(sql`
          insert into campaign_recipients (workspace_id, campaign_id, email, first_name, last_name, company, position)
          select ${c.workspaceId}, ${c.id}, p.email, p."firstName", p."lastName", p.company, p.n
          from jsonb_to_recordset(${JSON.stringify(parsePasted(c.toText).people.slice(0, maxPaste).map((x, n) => ({ ...x, n })))}::jsonb)
            as p(email text, "firstName" text, "lastName" text, company text, n int)
          where not exists (select 1 from suppressions s where s.workspace_id = ${c.workspaceId} and s.email = p.email)
            and not ${emailedToday(c.workspaceId, sql`p.email`, oncePerDay)}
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
        insert into campaign_recipients (workspace_id, campaign_id, contact_id, email, first_name, last_name, company, position)
        select ${c.workspaceId}, ${c.id}, ct.id, ct.email, ct.first_name, ct.last_name, ct.company, row_number() over (order by ct.created_at, ct.email)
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

/**
 * Picks a free email ID, then the next person waiting for one of its campaigns, reserves a daily slot and marks the
 * row "sending". It starts from the email IDs of campaigns that are sending (a short list) and locks only the IDs it
 * looks at, so many lanes and workers can claim at the same time; the person comes from an index on their
 * campaign's queue, so it stays quick however long the queue is.
 */
async function claim(): Promise<Claimed | null | "idle"> {
  const gap = (await systemSettings()).sendGapSeconds;
  return db.transaction(async (tx) => {
    const free = await tx.execute<{ id: string; smtp_host: string; workspace_id: string }>(sql`
      select a.id, a.smtp_host, a.workspace_id
      from campaigns c
      join workspaces w on w.id = c.workspace_id and w.status = 'active'
        and (w.billing_status in ('active', 'manual') or (w.billing_status = 'trialing' and (w.trial_ends_at is null or w.trial_ends_at > now() - interval '1 day')))
      join campaign_accounts ca on ca.campaign_id = c.id
      join sending_accounts a on a.id = ca.account_id and a.workspace_id = c.workspace_id and a.status = 'active'
      left join account_daily d on d.account_id = a.id and d.day = ${today}
      where c.status = 'sending'
        and (a.next_send_at is null or a.next_send_at <= now())
        and coalesce(d.sent, 0) < ${warmupLimit("a")}
      order by a.next_send_at nulls first, a.id
      limit 8
      for update of a skip locked`);
    if (!free.rows.length) return "idle";

    const seen = new Set<string>();
    for (const a of free.rows) {
      if (seen.has(a.id) || !canSendThrough(a.smtp_host)) continue;
      seen.add(a.id);
      // The next person for this ID, top to bottom. Anyone who unsubscribed meanwhile is skipped on the way.
      for (let tries = 0; tries < 5; tries++) {
        const [r] = (await tx.execute<{ id: string; workspace_id: string; campaign_id: string; email: string; first_name: string; last_name: string; company: string; attempts: number }>(sql`
          select r.id, r.workspace_id, r.campaign_id, r.email, r.first_name, r.last_name, r.company, r.attempts
          from campaign_accounts ca
          join campaigns c on c.id = ca.campaign_id and c.status = 'sending'
          join lateral (
            select * from campaign_recipients r
            where r.campaign_id = ca.campaign_id and r.status = 'pending' and r.next_attempt_at <= now()
            order by r.next_attempt_at, r.position, r.email
            limit 1 for update skip locked) r on true
          where ca.account_id = ${a.id}
          order by r.next_attempt_at, c.started_at
          limit 1`)).rows;
        if (!r) break;
        const [blocked] = await tx.select({ e: suppressions.email }).from(suppressions).where(and(eq(suppressions.workspaceId, r.workspace_id), eq(suppressions.email, r.email)));
        if (blocked) {
          await tx.update(campaignRecipients).set({ status: "skipped", lastError: "On the unsubscribe list" }).where(eq(campaignRecipients.id, r.id));
          continue;
        }
        // Reserve today's slot; the condition keeps the count at or under the limit even with several workers.
        const reserved = await tx.execute(sql`
          insert into account_daily (account_id, day, sent) values (${a.id}, ${today}, 1)
          on conflict (account_id, day) do update set sent = account_daily.sent + 1
          where account_daily.sent < (select ${warmupLimit("s")} from sending_accounts s where s.id = ${a.id})
          returning sent`);
        if (!reserved.rows.length) break;
        await tx.update(sendingAccounts).set({ nextSendAt: sql`now() + make_interval(secs => ${gap})` }).where(eq(sendingAccounts.id, a.id));
        await tx.update(campaignRecipients).set({ status: "sending", accountId: a.id, attempts: sql`${campaignRecipients.attempts} + 1`, nextAttemptAt: sql`now()` }).where(eq(campaignRecipients.id, r.id));
        const [account] = await tx.select().from(sendingAccounts).where(eq(sendingAccounts.id, a.id));
        return {
          recipient: { id: r.id, workspaceId: r.workspace_id, campaignId: r.campaign_id, email: r.email, firstName: r.first_name, lastName: r.last_name, company: r.company, attempts: r.attempts + 1 },
          account,
        };
      }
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

// Where each mail server is, looked up again every 5 minutes rather than before every email.
const servers = new Map<string, { at: number; address: string }>();
async function serverFor(host: string, port: number): Promise<{ address?: string; error?: string }> {
  const key = `${host}:${port}`, hit = servers.get(key);
  if (hit && Date.now() - hit.at < 300_000) return { address: hit.address };
  const found = await checkMailServer(host, port, "smtp");
  if (found.address) {
    servers.set(key, { at: Date.now(), address: found.address });
    if (servers.size > 500) servers.delete(servers.keys().next().value!);
  }
  return found;
}

/**
 * Sends emails, `lanes` at a time. claim() locks the email ID it picks and moves its next send time on, so each
 * lane sends from a different ID and no ID goes faster than its gap. Stops after `max` emails or when nothing is due.
 */
export async function sendSome(lanes: number, max: number) {
  let tried = 0;
  const lane = async () => {
    while (tried < max) {
      const job = await claim();
      if (job === "idle" || job === null) return;
      tried++;
      await deliver(job);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, lanes) }, lane));
  return tried;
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
    const server = await serverFor(account.smtpHost, account.smtpPort);
    if (server.error) throw Object.assign(new Error(server.error), { code: "ECONNECTION" });
    await (await smtpTransport(settings, server.address!)).sendMail({
      from: { name: account.fromName, address: account.email }, to: r.email, subject: mail.subject, html: mail.plain ? undefined : mail.html, text: mail.text,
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

/** One round of everything, in order. Tests call it directly; the running worker uses startWorker(). */
export async function tick() {
  await beat();
  await startDueCampaigns();
  await failStuckSends();
  const s = await systemSettings();
  const tried = s.sendingPaused ? 0 : await sendSome(s.sendLanes, PER_TICK);
  await finishCampaigns();
  // Read replies, bounces and spam from email IDs with IMAP, a few at a time.
  if (!s.inboxPaused) await syncDueMailboxes(s.inboxLanes, s.inboxEveryMinutes).catch(() => 0);
  return tried;
}

/** Records that this worker (and "a worker", for the overview) is alive. */
async function beat() {
  const now = new Date();
  for (const name of ["worker", `worker:${WORKER_ID}`]) await db.insert(heartbeats).values({ name, at: now }).onConflictDoUpdate({ target: heartbeats.name, set: { at: now } });
}

/** Clean-up runs at most once an hour across all workers: whichever claims the "cleanup" heartbeat first does it. */
async function cleanUpIfDue() {
  await db.insert(heartbeats).values({ name: "cleanup", at: new Date(0) }).onConflictDoNothing();
  const claimed = await db.execute(sql`update heartbeats set at = now() where name = 'cleanup' and at < now() - interval '1 hour' returning name`);
  if (claimed.rows.length) await cleanUp();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs the worker forever, as three loops that don't wait for each other: sending (several email IDs at once),
 * reading inboxes (several at once) and an hourly clean-up. Admin System settings are read every 15 seconds, so
 * a change applies without a restart. Errors are logged by code only and the loops carry on.
 */
export function startWorker({ everyMs = 2000, log = true } = {}) {
  let stopped = false;
  const report = (where: string) => (e: unknown) => { if (log) console.error(`Worker ${where}:`, (e as { code?: string }).code ?? (e as Error).name ?? "error"); return 0; };
  const sending = (async () => {
    while (!stopped) {
      const n = await (async () => {
        await beat();
        await startDueCampaigns();
        await failStuckSends();
        const s = await systemSettings();
        if (s.sendingPaused) return 0;
        const sent = await sendSome(s.sendLanes, s.sendLanes * 20);
        await finishCampaigns();
        return sent;
      })().catch(report("sending"));
      if (!n && !stopped) await sleep(everyMs);
    }
  })();
  const reading = (async () => {
    while (!stopped) {
      const n = await (async () => {
        const s = await systemSettings();
        return s.inboxPaused ? 0 : syncDueMailboxes(s.inboxLanes, s.inboxEveryMinutes);
      })().catch(report("inbox"));
      if (!n && !stopped) await sleep(Math.max(everyMs, 5000));
    }
  })();
  const tidying = (async () => {
    while (!stopped) {
      await cleanUpIfDue().catch(report("clean-up"));
      for (let i = 0; i < 60 && !stopped; i++) await sleep(5000);
    }
  })();
  return async () => { stopped = true; await Promise.all([sending, reading, tidying]); };
}
