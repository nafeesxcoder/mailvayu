// How the whole platform runs, set from the admin panel: a switch to stop all sending, how many emails and
// inboxes each worker handles at once, the gap between emails, the most people one email can go to, and how long
// old inbox mail and tracking events are kept. Also the numbers the admin System page shows.
// Settings live in one database row, so every worker on every server picks up a change within SETTINGS_TTL.
import { sql } from "drizzle-orm";
import * as z from "zod";
import { db } from "./db/index.ts";
import { appSettings, heartbeats } from "./db/schema.ts";

export const SYSTEM_DEFAULTS = {
  /** Stops every email ID on the platform from sending. Queued emails wait and go when it's switched back on. */
  sendingPaused: false,
  /** Emails one worker sends at the same time, each from a different email ID. */
  sendLanes: 5,
  /** Seconds each email ID waits between two emails. */
  sendGapSeconds: 20,
  /** The most people one email can be pasted for. */
  maxPaste: 100,
  /** One email a day per person. Off lets the same address get any number of emails a day (for testing). */
  oncePerDay: true,
  /** Stops reading inboxes (replies, bounces). Sending carries on. */
  inboxPaused: false,
  /** How often each email ID's inbox is read. */
  inboxEveryMinutes: 2,
  /** Inboxes one worker reads at the same time. */
  inboxLanes: 5,
  /** Inbox mail older than this is deleted from MailVayu (it stays in Gmail). */
  keepInboxDays: 180,
  /** Open, click and other tracking events older than this are deleted. Campaign totals are kept. */
  keepEventsDays: 365,
};
export type System = typeof SYSTEM_DEFAULTS;

const whole = (min: number, max: number, label: string) => z.coerce.number().int(`${label} must be a whole number`).min(min, `${label}: at least ${min}`).max(max, `${label}: at most ${max}`);
const schema = z.object({
  sendingPaused: z.boolean(),
  sendLanes: whole(1, 50, "Emails at once"),
  sendGapSeconds: whole(0, 600, "Gap between emails"),
  maxPaste: whole(1, 1000, "People per email"),
  oncePerDay: z.boolean(),
  inboxPaused: z.boolean(),
  inboxEveryMinutes: whole(1, 120, "Read inboxes every"),
  inboxLanes: whole(1, 50, "Inboxes at once"),
  keepInboxDays: whole(7, 3650, "Keep inbox mail"),
  keepEventsDays: whole(30, 3650, "Keep tracking events"),
});

/** The gap from SEND_INTERVAL_SECONDS is the default until an admin sets one. */
const defaults = (): System => ({ ...SYSTEM_DEFAULTS, sendGapSeconds: Number(process.env.SEND_INTERVAL_SECONDS ?? SYSTEM_DEFAULTS.sendGapSeconds) });

const SETTINGS_TTL = 15_000;
let cache: { at: number; value: System } | null = null;

/** The current settings, read at most every 15 seconds per process. */
export async function systemSettings({ fresh = false } = {}): Promise<System> {
  if (!fresh && cache && Date.now() - cache.at < SETTINGS_TTL) return cache.value;
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(sql`${appSettings.id} = 'system'`);
  // Saved values are checked again, so a bad row never stops the workers: anything unusable falls back to the default.
  const saved = (row?.value ?? {}) as Partial<System>;
  const value = defaults();
  for (const key of Object.keys(value) as (keyof System)[]) {
    const ok = schema.shape[key].safeParse(saved[key]);
    if (saved[key] !== undefined && ok.success) (value as Record<string, unknown>)[key] = ok.data;
  }
  cache = { at: Date.now(), value };
  return value;
}

/** Saves settings from the admin form. Checkboxes arrive as "on" or missing. */
export async function saveSystemSettings(input: Record<string, unknown>): Promise<{ error?: string; done?: string; changed?: string[] }> {
  const before = await systemSettings({ fresh: true });
  const parsed = schema.safeParse({ ...input, sendingPaused: input.sendingPaused === "on" || input.sendingPaused === true, inboxPaused: input.inboxPaused === "on" || input.inboxPaused === true, oncePerDay: input.oncePerDay === "on" || input.oncePerDay === true });
  if (!parsed.success) return { error: parsed.error.issues.map((i) => i.message).join(". ") + "." };
  await db.insert(appSettings).values({ id: "system", value: parsed.data, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.id, set: { value: parsed.data, updatedAt: new Date() } });
  cache = null;
  const changed = (Object.keys(parsed.data) as (keyof System)[]).filter((k) => parsed.data[k] !== before[k]).map((k) => `${k}: ${before[k]} → ${parsed.data[k]}`);
  return { done: changed.length ? "Settings saved. Workers use them within 15 seconds." : "Nothing changed.", changed };
}

/** Turns all sending on or off, keeping the other settings. */
export async function setSendingPaused(paused: boolean) {
  const current = await systemSettings({ fresh: true });
  return saveSystemSettings({ ...current, sendingPaused: paused, inboxPaused: current.inboxPaused });
}

/* ---------- health ---------- */

/** A worker that hasn't checked in for this long is shown as stopped. */
const WORKER_ALIVE_SECONDS = 90;

/** What the admin System page shows: the queue, how fast mail goes out, workers, inbox reading and storage. */
export async function systemHealth() {
  const tz = process.env.SEND_TIMEZONE || "Asia/Kolkata";
  const [queue, speed, ids, inbox, workers, sizes, [dbSize]] = await Promise.all([
    db.execute<{ waiting: number; due: number; sending: number; oldest: Date | null }>(sql`
      select (count(*) filter (where r.status = 'pending'))::int as waiting,
             (count(*) filter (where r.status = 'pending' and r.next_attempt_at <= now()))::int as due,
             (count(*) filter (where r.status = 'sending'))::int as sending,
             min(r.next_attempt_at) filter (where r.status = 'pending' and r.next_attempt_at <= now()) as oldest
      from campaign_recipients r join campaigns c on c.id = r.campaign_id and c.status = 'sending'
      where r.status in ('pending', 'sending')`),
    db.execute<{ last_hour: number; today: number; failed_today: number; bounced_today: number }>(sql`
      select (count(*) filter (where sent_at > now() - interval '1 hour'))::int as last_hour,
             (count(*) filter (where (sent_at at time zone ${tz})::date = (now() at time zone ${tz})::date))::int as today,
             (count(*) filter (where status = 'failed' and bounced_at is null and next_attempt_at > now() - interval '1 day'))::int as failed_today,
             (count(*) filter (where bounced_at > now() - interval '1 day'))::int as bounced_today
      from campaign_recipients where sent_at > now() - interval '2 days' or status = 'failed' or bounced_at is not null`),
    db.execute<{ status: string; n: number }>(sql`select status, count(*)::int as n from sending_accounts group by status`),
    db.execute<{ with_inbox: number; behind: number; oldest: Date | null }>(sql`
      select count(*)::int as with_inbox,
             (count(*) filter (where imap_synced_at is null or imap_synced_at < now() - interval '15 minutes'))::int as behind,
             min(imap_synced_at) as oldest
      from sending_accounts where imap_host is not null and status <> 'paused'`),
    db.select({ name: heartbeats.name, at: heartbeats.at }).from(heartbeats).where(sql`${heartbeats.name} like 'worker:%' and ${heartbeats.at} > now() - make_interval(secs => ${WORKER_ALIVE_SECONDS})`).orderBy(heartbeats.name),
    db.execute<{ name: string; bytes: number; rows: number }>(sql`
      select c.relname as name, pg_total_relation_size(c.oid)::bigint as bytes, greatest(c.reltuples, 0)::bigint as rows
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' order by pg_total_relation_size(c.oid) desc limit 6`),
    db.execute<{ bytes: number }>(sql`select pg_database_size(current_database())::bigint as bytes`).then((r) => r.rows),
  ]);
  const alive = Date.now() - WORKER_ALIVE_SECONDS * 1000;
  return {
    queue: queue.rows[0],
    speed: speed.rows[0],
    ids: Object.fromEntries(ids.rows.map((r) => [r.status, Number(r.n)])) as Record<string, number>,
    inbox: inbox.rows[0],
    workers: workers.map((w) => ({ name: w.name.slice("worker:".length), at: w.at, alive: w.at.getTime() > alive })),
    tables: sizes.rows.map((t) => ({ name: t.name, bytes: Number(t.bytes), rows: Number(t.rows) })),
    databaseBytes: Number(dbSize.bytes),
  };
}

/* ---------- clean-up ---------- */

/**
 * Deletes what's no longer needed, so the database doesn't grow without end: inbox mail and tracking events past
 * their keep time, and expired sessions, codes, rate-limit counters and old daily counts. Small batches, so it never
 * holds long locks; run again to go on. Returns how many rows went.
 */
export async function cleanUp(batch = 5000) {
  const s = await systemSettings({ fresh: true });
  const run = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rowCount ?? 0;
  return {
    inbox: await run(sql`delete from inbox_messages where id in (select id from inbox_messages where sent_at < now() - make_interval(days => ${s.keepInboxDays}) limit ${batch})`),
    events: await run(sql`delete from events where id in (select id from events where created_at < now() - make_interval(days => ${s.keepEventsDays}) limit ${batch})`),
    sessions: await run(sql`delete from sessions where expires_at < now() - interval '1 day'`),
    codes: await run(sql`delete from email_tokens where expires_at < now() - interval '1 day'`),
    limits: await run(sql`delete from rate_limits where reset_at < now() - interval '1 day'`),
    daily: await run(sql`delete from account_daily where day < current_date - 60`),
  };
}
