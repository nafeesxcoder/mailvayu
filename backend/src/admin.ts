// Platform administration. Reads and changes data across every workspace, so every function takes the
// viewer and refuses anyone who isn't a platform admin. Every change is written to the audit log.
import { and, count, desc, eq, gte, ilike, inArray, isNotNull, or, sql } from "drizzle-orm";
import * as z from "zod";
import { db } from "./db/index.ts";
import { adminNotes, auditLog, campaignRecipients, campaigns, contactMessages, emailTokens, heartbeats, members, promoCodes, promoRedemptions, sendingAccounts, sessions, users, workspaces } from "./db/schema.ts";
import { sendResetCode } from "./auth/index.ts";
import { PLANS, SALE_PLAN_IDS, type PlanId } from "./plans.ts";
import { config as billingConfig, subscriptionStatus } from "./billing/index.ts";
import { fitDailyLimits } from "./accounts/index.ts";
import { cleanUp, saveSystemSettings, setSendingPaused, systemHealth, systemSettings } from "./system.ts";

export type Viewer = { id: string; email: string; isPlatformAdmin: boolean };
export type Result = { error?: string; done?: string };

export function guard(viewer: Viewer) {
  if (!viewer.isPlatformAdmin) throw new Error("Platform admins only");
}
const ok = (v: unknown): v is string => z.uuid().safeParse(v).success;
const likeOf = (q?: string) => (q?.trim() ? `%${q.trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null);

export async function audit(viewer: Viewer, action: string, targetType: string, targetId: string, detail = "") {
  await db.insert(auditLog).values({ actorId: viewer.id, actorEmail: viewer.email, action, targetType, targetId, detail: detail.slice(0, 500) });
}

/** A workspace is flagged when, over the last 30 days with at least 50 emails sent, more than 5% bounced or more than 1% unsubscribed. */
const FLAG = { minSent: 50, bounce: 0.05, unsubscribe: 0.01 };

/* ---------- overview ---------- */

export async function overview(viewer: Viewer) {
  guard(viewer);
  const day = sql`now() - interval '1 day'`, month = sql`now() - interval '30 days'`, week = sql`now() - interval '7 days'`;
  const [[u], [w], billing, [sends], [queue], accountsByStatus, [beat], [live], hooks] = await Promise.all([
    db.select({ total: count(), newWeek: sql<number>`(count(*) filter (where ${users.createdAt} > ${week}))::int`, confirmed: sql<number>`count(${users.emailVerifiedAt})::int`, blocked: sql<number>`count(${users.disabledAt})::int` }).from(users),
    db.select({ total: count(), paused: sql<number>`(count(*) filter (where ${workspaces.status} = 'paused'))::int` }).from(workspaces),
    db.select({ status: workspaces.billingStatus, plan: workspaces.plan, n: count() }).from(workspaces).groupBy(workspaces.billingStatus, workspaces.plan),
    db.select({
      today: sql<number>`(count(*) filter (where ${campaignRecipients.sentAt} > ${day}))::int`,
      month: sql<number>`(count(*) filter (where ${campaignRecipients.sentAt} > ${month}))::int`,
      bounced: sql<number>`(count(*) filter (where ${campaignRecipients.sentAt} > ${month} and ${campaignRecipients.bouncedAt} is not null))::int`,
      unsubscribed: sql<number>`(count(*) filter (where ${campaignRecipients.sentAt} > ${month} and ${campaignRecipients.unsubscribedAt} is not null))::int`,
      replied: sql<number>`(count(*) filter (where ${campaignRecipients.sentAt} > ${month} and ${campaignRecipients.repliedAt} is not null))::int`,
    // Only the last 30 days are read, through the sent_at index, so this stays quick with millions of emails.
    }).from(campaignRecipients).where(sql`${campaignRecipients.sentAt} > ${month}`),
    db.select({ pending: count() }).from(campaignRecipients).where(eq(campaignRecipients.status, "pending")),
    db.select({ status: sendingAccounts.status, n: count() }).from(sendingAccounts).groupBy(sendingAccounts.status),
    db.select({ at: heartbeats.at }).from(heartbeats).where(eq(heartbeats.name, "worker")),
    db.select({ sending: sql<number>`(count(*) filter (where ${campaigns.status} = 'sending'))::int`, scheduled: sql<number>`(count(*) filter (where ${campaigns.status} = 'scheduled'))::int` }).from(campaigns),
    db.select({ name: heartbeats.name, at: heartbeats.at }).from(heartbeats).where(inArray(heartbeats.name, ["razorpay_webhook", "razorpay_webhook_refused"])),
  ]);
  const paying = billing.filter((b) => b.status === "active");
  const mrr = paying.reduce((t, b) => t + PLANS[b.plan as PlanId].monthly * b.n, 0);
  const by = (s: string) => billing.filter((b) => b.status === s).reduce((t, b) => t + b.n, 0);
  return {
    users: u, workspaces: { ...w, trialing: by("trialing"), active: by("active"), pastDue: by("past_due"), manual: by("manual"), none: by("none"), cancelled: by("cancelled") },
    mrr, sends, queue: queue.pending, campaigns: live,
    accounts: Object.fromEntries(accountsByStatus.map((a) => [a.status, a.n])) as Record<string, number>,
    workerAt: beat?.at ?? null,
    /** When Razorpay's webhook last arrived, and last arrived with a signature that didn't match RAZORPAY_WEBHOOK_SECRET. */
    payments: billingConfig().configured,
    webhookAt: hooks.find((h) => h.name === "razorpay_webhook")?.at ?? null,
    webhookRefusedAt: hooks.find((h) => h.name === "razorpay_webhook_refused")?.at ?? null,
    messagesWaiting: (await db.select({ n: count() }).from(contactMessages).where(sql`${contactMessages.handledAt} is null`))[0].n,
    flagged: (await listWorkspaces(viewer, { flaggedOnly: true })).rows.slice(0, 5),
  };
}

/* ---------- workspaces ---------- */

export async function listWorkspaces(viewer: Viewer, opts: { q?: string; filter?: string; page?: number; flaggedOnly?: boolean }) {
  guard(viewer);
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const like = likeOf(opts.q);
  const filter = opts.filter ?? "";
  const rows = await db.execute<{ id: string; name: string; status: string; plan: string; billing_status: string; created_at: Date; owner: string | null; members: number; ids: number; sent: number; bounced: number; unsubscribed: number; trial_ends_at: Date | null }>(sql`
    select w.id, w.name, w.status, w.plan, w.billing_status, w.created_at, w.trial_ends_at,
      (select u.email from members m join users u on u.id = m.user_id where m.workspace_id = w.id and m.role = 'owner' limit 1) as owner,
      (select count(*)::int from members m where m.workspace_id = w.id) as members,
      (select count(*)::int from sending_accounts a where a.workspace_id = w.id) as ids,
      coalesce(s.sent, 0) as sent, coalesce(s.bounced, 0) as bounced, coalesce(s.unsubscribed, 0) as unsubscribed
    from workspaces w
    left join lateral (
      select count(*)::int as sent, count(r.bounced_at)::int as bounced, count(r.unsubscribed_at)::int as unsubscribed
      from campaign_recipients r where r.workspace_id = w.id and r.sent_at > now() - interval '30 days') s on true
    where true
      ${like ? sql`and (w.name ilike ${like} or exists (select 1 from members m join users u on u.id = m.user_id where m.workspace_id = w.id and u.email ilike ${like}))` : sql``}
      ${filter === "paused" ? sql`and w.status = 'paused'` : sql``}
      ${["trialing", "active", "past_due", "cancelled", "manual", "none"].includes(filter) ? sql`and w.billing_status = ${filter}` : sql``}
      ${opts.flaggedOnly || filter === "flagged" ? sql`and coalesce(s.sent, 0) >= ${FLAG.minSent} and (coalesce(s.bounced, 0) > coalesce(s.sent, 0) * ${FLAG.bounce}::numeric or coalesce(s.unsubscribed, 0) > coalesce(s.sent, 0) * ${FLAG.unsubscribe}::numeric)` : sql``}
    order by w.created_at desc limit 51 offset ${(page - 1) * 50}`);
  const list = rows.rows.map((r) => ({ ...r, flagged: r.sent >= FLAG.minSent && (r.bounced > r.sent * FLAG.bounce || r.unsubscribed > r.sent * FLAG.unsubscribe) }));
  return { rows: list.slice(0, 50), page, hasMore: list.length > 50 };
}

export async function workspaceDetail(viewer: Viewer, id: string) {
  guard(viewer);
  if (!ok(id)) return null;
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, id));
  if (!ws) return null;
  const [people, accounts, recent, [stats], history] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email, role: members.role, confirmed: users.emailVerifiedAt, disabledAt: users.disabledAt, createdAt: users.createdAt })
      .from(members).innerJoin(users, eq(users.id, members.userId)).where(eq(members.workspaceId, id)),
    db.select({ id: sendingAccounts.id, email: sendingAccounts.email, provider: sendingAccounts.provider, status: sendingAccounts.status, dailyLimit: sendingAccounts.dailyLimit, lastError: sendingAccounts.lastError })
      .from(sendingAccounts).where(eq(sendingAccounts.workspaceId, id)),
    db.select({ id: campaigns.id, name: campaigns.name, status: campaigns.status, subject: campaigns.subject, createdAt: campaigns.createdAt,
      // Drizzle leaves a column unqualified when a query reads one table, and inside the subquery that would mean
      // r.id; so the outer column is named in full.
      sent: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = "campaigns"."id" and r.sent_at is not null)` })
      .from(campaigns).where(eq(campaigns.workspaceId, id)).orderBy(desc(campaigns.createdAt)).limit(20),
    db.select({ sent: count(), bounced: count(campaignRecipients.bouncedAt), unsubscribed: count(campaignRecipients.unsubscribedAt), replied: count(campaignRecipients.repliedAt) })
      .from(campaignRecipients).where(and(eq(campaignRecipients.workspaceId, id), gte(campaignRecipients.sentAt, sql`now() - interval '30 days'`))),
    db.select().from(auditLog).where(and(eq(auditLog.targetType, "workspace"), eq(auditLog.targetId, id))).orderBy(desc(auditLog.createdAt)).limit(20),
  ]);
  return { ws, people, accounts, recent, stats, history };
}

export async function setWorkspacePaused(viewer: Viewer, id: unknown, paused: boolean, reason: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such workspace." };
  const why = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
  if (paused && !why) return { error: "Write a reason. The workspace’s members see it." };
  const [row] = await db.update(workspaces).set({ status: paused ? "paused" : "active", pausedReason: paused ? why : null }).where(eq(workspaces.id, id)).returning({ id: workspaces.id });
  if (!row) return { error: "No such workspace." };
  await audit(viewer, paused ? "pause workspace" : "resume workspace", "workspace", id, why);
  return { done: paused ? "Workspace paused. Its campaigns stop sending." : "Workspace resumed." };
}

const PAYING = ["active", "trialing", "past_due"];

/** Gives a workspace a paid plan for free (family, friends, partners). It is never billed and has no end date. */
export async function giveFreePlan(viewer: Viewer, id: unknown, plan: unknown): Promise<Result> {
  guard(viewer);
  const p = z.enum(SALE_PLAN_IDS).safeParse(plan);
  if (!ok(id) || !p.success) return { error: "Choose a plan." };
  const [w] = await db.select({ status: workspaces.billingStatus, sub: workspaces.subscriptionId }).from(workspaces).where(eq(workspaces.id, id));
  if (!w) return { error: "No such workspace." };
  if (w.sub && PAYING.includes(w.status)) {
    // Allowed when Razorpay no longer has a live subscription for it (for example one bought in test mode).
    const status = await subscriptionStatus(w.sub);
    if (status === null) return { error: "Razorpay isn’t answering, so we can’t check this workspace’s paid plan. Try again in a few minutes." };
    if (!["missing", "cancelled", "completed", "expired"].includes(status)) return { error: "This workspace pays through Razorpay. Cancel that subscription first (their Billing page, or the Razorpay dashboard), then give the free plan." };
  }
  await db.update(workspaces).set({ plan: p.data, billingStatus: "manual", pendingPlan: null, cancelAtPeriodEnd: false, subscriptionId: null }).where(eq(workspaces.id, id));
  await fitDailyLimits(id, p.data);
  await audit(viewer, "give free plan", "workspace", id, PLANS[p.data].name);
  return { done: `${PLANS[p.data].name} plan is now active for this workspace, free. It will never be billed.` };
}

/** Takes a free plan away. The workspace then needs a paid plan (or the ₹1 trial) to send again. */
export async function removeFreePlan(viewer: Viewer, id: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such workspace." };
  const [row] = await db.update(workspaces).set({ plan: "trial", billingStatus: "none" })
    .where(and(eq(workspaces.id, id), eq(workspaces.billingStatus, "manual"))).returning({ id: workspaces.id });
  if (!row) return { error: "This workspace doesn’t have a free plan." };
  await fitDailyLimits(id, "trial");
  await audit(viewer, "remove free plan", "workspace", id);
  return { done: "Free plan removed. They need to choose a plan to send again." };
}

export async function extendTrial(viewer: Viewer, id: unknown, days: unknown): Promise<Result> {
  guard(viewer);
  const d = z.coerce.number().int().min(1).max(60).safeParse(days);
  if (!ok(id) || !d.success) return { error: "Choose between 1 and 60 days." };
  const [row] = await db.update(workspaces).set({ trialEndsAt: sql`greatest(coalesce(${workspaces.trialEndsAt}, now()), now()) + make_interval(days => ${d.data})` })
    .where(and(eq(workspaces.id, id), eq(workspaces.billingStatus, "trialing"))).returning({ id: workspaces.id });
  if (!row) return { error: "Only a workspace in its trial can get more trial days." };
  await audit(viewer, "extend trial", "workspace", id, `${d.data} days`);
  return { done: `Trial extended by ${d.data} days.` };
}

/* ---------- users ---------- */

export type UserFilter = "" | "blocked" | "unconfirmed" | "admins" | "new";

export async function listUsers(viewer: Viewer, opts: { q?: string; page?: number; filter?: string; all?: boolean }) {
  guard(viewer);
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const like = likeOf(opts.q);
  const filter = {
    blocked: isNotNull(users.disabledAt), unconfirmed: sql`${users.emailVerifiedAt} is null`, admins: eq(users.isPlatformAdmin, true),
    new: gte(users.createdAt, sql`now() - interval '7 days'`),
  }[opts.filter as Exclude<UserFilter, "">];
  const rows = await db.select({
    id: users.id, name: users.name, email: users.email, confirmed: users.emailVerifiedAt, isPlatformAdmin: users.isPlatformAdmin, disabledAt: users.disabledAt, createdAt: users.createdAt,
    // The outer column is named in full: Drizzle leaves it unqualified in a one-table query, and inside a subquery
    // that joins workspaces a bare "id" would mean w.id.
    workspace: sql<string | null>`(select w.name from members m join workspaces w on w.id = m.workspace_id where m.user_id = "users"."id" limit 1)`,
    workspaceId: sql<string | null>`(select m.workspace_id from members m where m.user_id = "users"."id" limit 1)`,
    // The workspace they own, which a free plan goes to.
    ownedId: sql<string | null>`(select m.workspace_id from members m where m.user_id = "users"."id" and m.role = 'owner' order by m.created_at limit 1)`,
    ownedPlan: sql<string | null>`(select w.plan::text from members m join workspaces w on w.id = m.workspace_id where m.user_id = "users"."id" and m.role = 'owner' order by m.created_at limit 1)`,
    ownedBilling: sql<string | null>`(select w.billing_status::text from members m join workspaces w on w.id = m.workspace_id where m.user_id = "users"."id" and m.role = 'owner' order by m.created_at limit 1)`,
    lastSeen: users.lastLoginAt,
    workspaces: sql<number>`(select count(*)::int from members m where m.user_id = "users"."id")`,
  }).from(users).where(and(like ? or(ilike(users.email, like), ilike(users.name, like)) : undefined, filter))
    .orderBy(desc(users.createdAt)).limit(opts.all ? 10_000 : 51).offset(opts.all ? 0 : (page - 1) * 50);
  if (opts.all) return { rows, page: 1, hasMore: false };
  return { rows: rows.slice(0, 50), page, hasMore: rows.length > 50 };
}

export async function setUserBlocked(viewer: Viewer, id: unknown, blocked: boolean): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such user." };
  if (id === viewer.id) return { error: "You can’t block yourself." };
  const [row] = await db.update(users).set({ disabledAt: blocked ? new Date() : null }).where(eq(users.id, id)).returning({ email: users.email });
  if (!row) return { error: "No such user." };
  if (blocked) await db.delete(sessions).where(eq(sessions.userId, id));
  await audit(viewer, blocked ? "block user" : "unblock user", "user", id, row.email);
  return { done: blocked ? `${row.email} is blocked and logged out everywhere.` : `${row.email} can log in again.` };
}

export async function setUserAdmin(viewer: Viewer, id: unknown, admin: boolean): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such user." };
  if (id === viewer.id && !admin) return { error: "You can’t remove your own admin access. Ask another admin." };
  const [row] = await db.update(users).set({ isPlatformAdmin: admin }).where(and(eq(users.id, id), admin ? isNotNull(users.emailVerifiedAt) : undefined)).returning({ email: users.email });
  if (!row) return { error: admin ? "Only confirmed users can be admins." : "No such user." };
  await audit(viewer, admin ? "make admin" : "remove admin", "user", id, row.email);
  return { done: admin ? `${row.email} is now a platform admin.` : `${row.email} is no longer a platform admin.` };
}

/** Everyone who can open the owner console. */
export async function listAdmins(viewer: Viewer) {
  guard(viewer);
  return db.select({ id: users.id, name: users.name, email: users.email, lastLoginAt: users.lastLoginAt }).from(users).where(eq(users.isPlatformAdmin, true)).orderBy(users.name);
}

/** Makes someone with a MailVayu account an admin, by their email. */
export async function addAdmin(viewer: Viewer, email: unknown): Promise<Result> {
  guard(viewer);
  const e = z.string().trim().toLowerCase().max(254).pipe(z.email()).safeParse(email);
  if (!e.success) return { error: "Enter their email address." };
  const [u] = await db.select({ id: users.id, admin: users.isPlatformAdmin }).from(users).where(sql`lower(${users.email}) = ${e.data}`);
  if (!u) return { error: `There’s no MailVayu account for ${e.data}. They need to sign up first.` };
  if (u.admin) return { error: `${e.data} is already an admin.` };
  return setUserAdmin(viewer, u.id, true);
}

/* ---------- promo codes ---------- */

const promoCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/);

export async function listPromoCodes(viewer: Viewer) {
  guard(viewer);
  return db.select({
    code: promoCodes.code, percentOff: promoCodes.percentOff, days: promoCodes.days, active: promoCodes.active, createdAt: promoCodes.createdAt,
    used: sql<number>`(select count(*)::int from promo_redemptions r where r.code = "promo_codes"."code")`,
  }).from(promoCodes).orderBy(desc(promoCodes.createdAt));
}

/** Makes a promo code, or changes one. Plans started afterwards get the new discount; plans already started keep theirs. */
export async function savePromoCode(viewer: Viewer, code: unknown, percentOff: unknown, days: unknown): Promise<Result> {
  guard(viewer);
  const c = promoCode.safeParse(code);
  if (!c.success) return { error: "Use 3 to 30 letters or numbers for the code (- and _ are fine too)." };
  const pct = z.coerce.number().int().min(1).max(100).safeParse(percentOff);
  if (!pct.success) return { error: "The discount must be between 1% and 100%." };
  const d = z.coerce.number().int().min(1).max(365).safeParse(days);
  if (!d.success) return { error: "The discount must last between 1 and 365 days." };
  const [row] = await db.insert(promoCodes).values({ code: c.data, percentOff: pct.data, days: d.data, createdBy: viewer.id })
    .onConflictDoUpdate({ target: promoCodes.code, set: { percentOff: pct.data, days: d.data, active: true } })
    .returning({ created: sql<boolean>`(xmax = 0)` });
  await audit(viewer, row.created ? "make promo code" : "change promo code", "promo", c.data, `${c.data}: ${pct.data}% off for ${d.data} days`);
  return { done: `${c.data} ${row.created ? "is ready" : "is changed"}: ${pct.data}% off for ${d.data} days.` };
}

export async function setPromoActive(viewer: Viewer, code: unknown, active: boolean): Promise<Result> {
  guard(viewer);
  const c = promoCode.safeParse(code);
  if (!c.success) return { error: "No such promo code." };
  const [row] = await db.update(promoCodes).set({ active }).where(eq(promoCodes.code, c.data)).returning({ code: promoCodes.code });
  if (!row) return { error: "No such promo code." };
  await audit(viewer, active ? "turn on promo code" : "turn off promo code", "promo", c.data, c.data);
  return { done: active ? `${c.data} works again.` : `${c.data} is off. Plans already started with it keep their discount.` };
}

/** Deletes a code nobody has used. A used code stays, so the record of who used it stays too. */
export async function deletePromoCode(viewer: Viewer, code: unknown): Promise<Result> {
  guard(viewer);
  const c = promoCode.safeParse(code);
  if (!c.success) return { error: "No such promo code." };
  const [{ n }] = await db.select({ n: count() }).from(promoRedemptions).where(eq(promoRedemptions.code, c.data));
  if (n > 0) return { error: `${c.data} has been used, so it stays. Turn it off instead.` };
  const [row] = await db.delete(promoCodes).where(eq(promoCodes.code, c.data)).returning({ code: promoCodes.code });
  if (!row) return { error: "No such promo code." };
  await audit(viewer, "delete promo code", "promo", c.data, c.data);
  return { done: `${c.data} is deleted.` };
}

/* ---------- system ---------- */

/** The admin System page: settings that run the platform, and how it's doing right now. */
export async function systemPage(viewer: Viewer) {
  guard(viewer);
  const [settings, health] = await Promise.all([systemSettings({ fresh: true }), systemHealth()]);
  return { settings, health };
}

export async function updateSystem(viewer: Viewer, input: Record<string, unknown>): Promise<Result> {
  guard(viewer);
  const r = await saveSystemSettings(input);
  if (r.changed?.length) await audit(viewer, "change system settings", "system", "system", r.changed.join("; "));
  return { error: r.error, done: r.done };
}

/** The big switch: stops or restarts every email going out on the platform. */
export async function pauseAllSending(viewer: Viewer, paused: boolean): Promise<Result> {
  guard(viewer);
  const r = await setSendingPaused(paused);
  if (r.error) return { error: r.error };
  await audit(viewer, paused ? "pause all sending" : "resume all sending", "system", "system");
  return { done: paused ? "All sending is paused. Queued emails wait until you resume." : "Sending resumed." };
}

export async function cleanUpNow(viewer: Viewer): Promise<Result> {
  guard(viewer);
  const n = await cleanUp();
  await audit(viewer, "clean up", "system", "system", JSON.stringify(n));
  const total = Object.values(n).reduce((t, x) => t + x, 0);
  return { done: total ? `Deleted ${n.inbox} old inbox emails, ${n.events} old tracking events and ${n.sessions + n.codes + n.limits + n.daily} expired records.` : "Nothing old to delete." };
}

/* ---------- campaigns ---------- */

export async function liveCampaigns(viewer: Viewer) {
  guard(viewer);
  return db.select({
    id: campaigns.id, name: campaigns.name, subject: campaigns.subject, status: campaigns.status, workspaceId: campaigns.workspaceId, workspace: workspaces.name, startedAt: campaigns.startedAt, scheduledAt: campaigns.scheduledAt,
    total: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = ${campaigns.id})`,
    sent: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = ${campaigns.id} and r.sent_at is not null)`,
    bounced: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = ${campaigns.id} and r.bounced_at is not null)`,
  }).from(campaigns).innerJoin(workspaces, eq(workspaces.id, campaigns.workspaceId))
    .where(inArray(campaigns.status, ["sending", "scheduled", "paused"])).orderBy(desc(campaigns.updatedAt)).limit(100);
}

export async function stopCampaign(viewer: Viewer, id: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such campaign." };
  const [row] = await db.update(campaigns).set({ status: "paused", updatedAt: new Date() }).where(and(eq(campaigns.id, id), inArray(campaigns.status, ["sending", "scheduled"]))).returning({ name: campaigns.name, workspaceId: campaigns.workspaceId });
  if (!row) return { error: "That campaign isn’t sending or scheduled." };
  await audit(viewer, "pause campaign", "workspace", row.workspaceId, row.name);
  return { done: `“${row.name}” paused. Its workspace can resume it.` };
}

export async function auditEntries(viewer: Viewer, limit = 200) {
  guard(viewer);
  return db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(limit);
}


/* ---------- one user ---------- */

export async function userDetail(viewer: Viewer, id: string) {
  guard(viewer);
  if (!ok(id)) return null;
  const [u] = await db.select({ id: users.id, name: users.name, email: users.email, confirmed: users.emailVerifiedAt, isPlatformAdmin: users.isPlatformAdmin, disabledAt: users.disabledAt, createdAt: users.createdAt, lastLoginAt: users.lastLoginAt })
    .from(users).where(eq(users.id, id));
  if (!u) return null;
  const [memberships, [s], history, notes] = await Promise.all([
    db.select({ id: workspaces.id, name: workspaces.name, role: members.role, plan: workspaces.plan, billing: workspaces.billingStatus, status: workspaces.status, joinedAt: members.createdAt,
      members: sql<number>`(select count(*)::int from members x where x.workspace_id = ${workspaces.id})`,
      ids: sql<number>`(select count(*)::int from sending_accounts a where a.workspace_id = ${workspaces.id})`,
      sent: sql<number>`(select count(*)::int from campaign_recipients r where r.workspace_id = ${workspaces.id} and r.sent_at > now() - interval '30 days')` })
      .from(members).innerJoin(workspaces, eq(workspaces.id, members.workspaceId)).where(eq(members.userId, id)),
    db.select({ n: count(), until: sql<Date | null>`max(${sessions.expiresAt})` }).from(sessions).where(and(eq(sessions.userId, id), sql`${sessions.expiresAt} > now()`)),
    db.select().from(auditLog).where(and(eq(auditLog.targetType, "user"), eq(auditLog.targetId, id))).orderBy(desc(auditLog.createdAt)).limit(30),
    notesFor(viewer, "user", id),
  ]);
  return { user: u, memberships, sessions: s, history, notes };
}

/** Emails the user a password reset code, as if they had used "Forgot your password?". */
export async function sendPasswordReset(viewer: Viewer, id: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such user." };
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
  if (!u) return { error: "No such user." };
  await sendResetCode(u.email, { fromSupport: true });
  await audit(viewer, "send password reset", "user", id, u.email);
  return { done: `A password reset code was emailed to ${u.email}.` };
}

/** Marks the email as confirmed, for someone who can't receive the confirmation email. */
export async function confirmEmail(viewer: Viewer, id: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such user." };
  const [u] = await db.update(users).set({ emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())` }).where(eq(users.id, id)).returning({ email: users.email });
  if (!u) return { error: "No such user." };
  await db.delete(emailTokens).where(and(eq(emailTokens.userId, id), eq(emailTokens.purpose, "verify_email")));
  await audit(viewer, "confirm email", "user", id, u.email);
  return { done: `${u.email} is confirmed and can log in.` };
}

export async function logOutEverywhere(viewer: Viewer, id: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such user." };
  const gone = await db.delete(sessions).where(eq(sessions.userId, id)).returning({ t: sessions.tokenHash });
  await audit(viewer, "log out everywhere", "user", id, `${gone.length} session(s)`);
  return { done: gone.length ? "They’re logged out on every device." : "They weren’t logged in anywhere." };
}

/**
 * Deletes a user. Workspaces they alone belong to are deleted with them; a workspace they own that has
 * other members must get a new owner first, so nobody else loses their data.
 */
export async function deleteUser(viewer: Viewer, id: unknown, confirmEmailText: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such user." };
  if (id === viewer.id) return { error: "You can’t delete your own account here." };
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
  if (!u) return { error: "No such user." };
  if (String(confirmEmailText ?? "").trim().toLowerCase() !== u.email) return { error: `Type ${u.email} to confirm.` };
  const owned = await db.select({ id: workspaces.id, name: workspaces.name, members: sql<number>`(select count(*)::int from members x where x.workspace_id = ${workspaces.id})` })
    .from(members).innerJoin(workspaces, eq(workspaces.id, members.workspaceId)).where(and(eq(members.userId, id), eq(members.role, "owner")));
  const shared = owned.filter((w) => w.members > 1);
  if (shared.length) return { error: `They own ${shared.map((w) => w.name).join(", ")}, which other people use. Transfer ownership first.` };
  await db.transaction(async (tx) => {
    if (owned.length) await tx.delete(workspaces).where(inArray(workspaces.id, owned.map((w) => w.id)));
    await tx.delete(users).where(eq(users.id, id));
  });
  await audit(viewer, "delete user", "user", id, `${u.email}${owned.length ? `, with ${owned.length} workspace(s)` : ""}`);
  return { done: `${u.email} was deleted${owned.length ? " with their workspace" : ""}.` };
}

/* ---------- one workspace: more actions ---------- */

export async function transferOwnership(viewer: Viewer, workspaceId: unknown, newOwnerId: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(workspaceId) || !ok(newOwnerId)) return { error: "Choose a member." };
  const [target] = await db.select({ role: members.role, email: users.email }).from(members).innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.workspaceId, workspaceId), eq(members.userId, newOwnerId)));
  if (!target) return { error: "That person isn’t a member of this workspace." };
  if (target.role === "owner") return { error: "They already own it." };
  await db.transaction(async (tx) => {
    await tx.update(members).set({ role: "admin" }).where(and(eq(members.workspaceId, workspaceId), eq(members.role, "owner")));
    await tx.update(members).set({ role: "owner" }).where(and(eq(members.workspaceId, workspaceId), eq(members.userId, newOwnerId)));
  });
  await audit(viewer, "transfer ownership", "workspace", workspaceId, `to ${target.email}; the old owner is now an admin`);
  return { done: `${target.email} now owns the workspace. The previous owner became an admin.` };
}

/** Deletes a workspace and everything in it. The admin must type its name. */
export async function deleteWorkspace(viewer: Viewer, id: unknown, confirmName: unknown): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such workspace." };
  const [w] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, id));
  if (!w) return { error: "No such workspace." };
  if (String(confirmName ?? "").trim() !== w.name) return { error: `Type the workspace name, ${w.name}, to confirm.` };
  // People whose only workspace this is would be left with none, so they are deleted too.
  const alone = await db.select({ id: members.userId }).from(members)
    .where(and(eq(members.workspaceId, id), sql`not exists (select 1 from members m2 where m2.user_id = "members"."user_id" and m2.workspace_id <> ${id})`));
  const mine = alone.some((m) => m.id === viewer.id);
  if (mine) return { error: "This is your only workspace. Deleting it would delete your own account." };
  await db.transaction(async (tx) => {
    await tx.delete(workspaces).where(eq(workspaces.id, id));
    if (alone.length) await tx.delete(users).where(inArray(users.id, alone.map((m) => m.id)));
  });
  await audit(viewer, "delete workspace", "workspace", id, `${w.name}${alone.length ? `, and ${alone.length} user(s) with no other workspace` : ""}`);
  return { done: `${w.name} was deleted.` };
}

/** Pauses or resumes one email ID, e.g. one that is sending spam. */
export async function setAccountPaused(viewer: Viewer, accountId: unknown, paused: boolean): Promise<Result> {
  guard(viewer);
  if (!ok(accountId)) return { error: "No such email ID." };
  const [a] = await db.update(sendingAccounts).set({ status: paused ? "paused" : "active", lastError: paused ? "Paused by MailVayu support." : null })
    .where(eq(sendingAccounts.id, accountId)).returning({ email: sendingAccounts.email, workspaceId: sendingAccounts.workspaceId });
  if (!a) return { error: "No such email ID." };
  await audit(viewer, paused ? "pause email ID" : "resume email ID", "workspace", a.workspaceId, a.email);
  return { done: `${a.email} ${paused ? "is paused and won’t send" : "can send again"}.` };
}

/* ---------- notes ---------- */

export async function notesFor(viewer: Viewer, targetType: "user" | "workspace", targetId: string) {
  guard(viewer);
  return db.select().from(adminNotes).where(and(eq(adminNotes.targetType, targetType), eq(adminNotes.targetId, targetId))).orderBy(desc(adminNotes.createdAt)).limit(50);
}

export async function addNote(viewer: Viewer, targetType: unknown, targetId: unknown, note: unknown): Promise<Result> {
  guard(viewer);
  const t = z.enum(["user", "workspace"]).safeParse(targetType);
  const text = z.string().trim().min(1, "Write a note").max(2000, "Keep notes under 2,000 characters").safeParse(note);
  if (!t.success || !ok(targetId)) return { error: "Nothing to attach the note to." };
  if (!text.success) return { error: text.error.issues[0].message };
  await db.insert(adminNotes).values({ targetType: t.data, targetId, note: text.data, authorEmail: viewer.email });
  return { done: "Note saved." };
}

/* ---------- website messages ---------- */

/** For the admin menu badge: website messages nobody has handled yet. */
export async function messagesWaiting(viewer: Viewer) {
  guard(viewer);
  const [{ waiting }] = await db.select({ waiting: count() }).from(contactMessages).where(sql`${contactMessages.handledAt} is null`);
  return waiting;
}

export async function contactInbox(viewer: Viewer, opts: { show?: string }) {
  guard(viewer);
  const open = opts.show !== "handled";
  const rows = await db.select().from(contactMessages)
    .where(open ? sql`${contactMessages.handledAt} is null` : isNotNull(contactMessages.handledAt))
    .orderBy(desc(contactMessages.createdAt)).limit(200);
  const [{ waiting }] = await db.select({ waiting: count() }).from(contactMessages).where(sql`${contactMessages.handledAt} is null`);
  return { rows, waiting };
}

export async function setMessageHandled(viewer: Viewer, id: unknown, handled: boolean): Promise<Result> {
  guard(viewer);
  if (!ok(id)) return { error: "No such message." };
  const [m] = await db.update(contactMessages).set(handled ? { handledAt: new Date(), handledBy: viewer.email } : { handledAt: null, handledBy: null })
    .where(eq(contactMessages.id, id)).returning({ email: contactMessages.email });
  return m ? { done: handled ? `Marked handled.` : "Moved back to waiting." } : { error: "No such message." };
}
