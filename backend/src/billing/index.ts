// Billing through Razorpay Subscriptions.
//
// Trial: the customer pays ₹1 now (an add-on on the first invoice) and sets up auto-pay (card or UPI AutoPay
// mandate). The trial plan starts charging after TRIAL_DAYS and renews monthly until cancelled. Razorpay sends
// the pre-debit notice before each charge, as RBI rules require.
//
// Promo codes work the same way: the customer pays the plan's price for the code's days, less its discount, when the
// plan starts, and the normal monthly price after those days. Razorpay doesn't let a UPI AutoPay or e-mandate
// subscription change its price later, so the discount is paid up front rather than taken off each month.
//
// The browser never decides the outcome: the checkout result is checked with Razorpay's signature, and the
// lasting state comes from signed webhooks, each handled once. A payment can also finish without the browser hearing
// about it (on phones Razorpay's window often closes while the customer approves the payment in their UPI app), so
// MailVayu asks Razorpay itself too: while a checkout is open, when Billing opens and before a new checkout starts.
// A workspace pays for one subscription; a second one that gets paid is cancelled, so nobody is charged twice.
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import * as z from "zod";
import { db } from "../db/index.ts";
import { billingEvents, heartbeats, promoCodes, promoRedemptions, workspaces } from "../db/schema.ts";
import { PLANS, SALE_PLAN_IDS, TRIAL_DAYS, TRIAL_PLAN, type PlanId, type SalePlanId } from "../plans.ts";

export type Result = { error?: string; done?: string };
type Paid = SalePlanId;
/** The parts of a Razorpay subscription that billing reads. Times are Unix seconds. */
type Sub = { id: string; status: string; plan_id?: string; notes?: Record<string, string>; current_end?: number | null; start_at?: number | null; created_at?: number };
/** A promo code as a customer gets it. */
export type Promo = { code: string; percentOff: number; days: number };

export function config() {
  const env = process.env;
  const planIds: Record<Paid, string> = { starter: env.RAZORPAY_PLAN_STARTER ?? "", growth: env.RAZORPAY_PLAN_GROWTH ?? "", pro: env.RAZORPAY_PLAN_PRO ?? "", max: env.RAZORPAY_PLAN_MAX ?? "" };
  const keyId = env.RAZORPAY_KEY_ID ?? "", keySecret = env.RAZORPAY_KEY_SECRET ?? "", webhookSecret = env.RAZORPAY_WEBHOOK_SECRET ?? "";
  return { keyId, keySecret, webhookSecret, planIds, api: (env.RAZORPAY_API_BASE ?? "https://api.razorpay.com/v1").replace(/\/$/, ""), configured: Boolean(keyId && keySecret && webhookSecret && Object.values(planIds).every(Boolean)) };
}
const planFor = (razorpayPlanId: string) => (Object.entries(config().planIds).find(([, id]) => id === razorpayPlanId)?.[0] ?? null) as Paid | null;

async function razorpay(method: "GET" | "POST" | "PATCH", path: string, body?: unknown, extra: Record<string, string> = {}) {
  const c = config();
  const res = await fetch(`${c.api}${path}`, {
    method, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000),
    headers: { "Content-Type": "application/json", Authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString("base64")}`, ...extra },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { description?: string } };
  if (!res.ok) {
    const message = res.status >= 500 ? `Razorpay isn’t responding right now (${res.status}). Please try again in a few minutes.` : data.error?.description ?? `Razorpay ${res.status}`;
    throw Object.assign(new Error(message), { code: "RAZORPAY", status: res.status });
  }
  return data;
}

/** A subscription, or null when these keys don't know it (say, one made in test mode). Throws when Razorpay can't be reached. */
async function fetchSub(id: string): Promise<Sub | null> {
  try {
    return (await razorpay("GET", `/subscriptions/${encodeURIComponent(id)}`)) as unknown as Sub;
  } catch (e) {
    const status = (e as { status?: number }).status ?? 0;
    if (status >= 400 && status < 500) return null;
    throw e;
  }
}

/**
 * What Razorpay knows about a subscription with the current keys: its status, "missing" when these keys don't know it
 * (for example one made in test mode before going live), or null when Razorpay can't be reached.
 */
export async function subscriptionStatus(id: string): Promise<string | null> {
  try {
    const sub = await fetchSub(id);
    return sub ? String(sub.status ?? "unknown") : "missing";
  } catch {
    return null;
  }
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hmac = (secret: string, value: string) => createHmac("sha256", secret).update(value).digest("hex");
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const isPaid = (sub: Sub) => sub.status === "authenticated" || sub.status === "active";
/** A trial ends when Razorpay takes the first payment for the plan. */
const trialEnd = (sub: Sub) => new Date(sub.start_at && sub.start_at * 1000 > Date.now() ? sub.start_at * 1000 : Date.now() + TRIAL_DAYS * 86_400_000);
/** The days a promo code paid for end when Razorpay takes the first monthly payment. */
const paidUntil = (sub: Sub) => (sub.start_at ? new Date(sub.start_at * 1000) : null);
const day = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Kolkata" }).format(d) : "the end of the time paid for");
/** A plan cancelled to stop at the end of its paid time, once that time is over. */
const lapsed = (w: { cancelAtPeriodEnd: boolean; currentPeriodEnd: Date | null }) => w.cancelAtPeriodEnd && Boolean(w.currentPeriodEnd) && w.currentPeriodEnd!.getTime() <= Date.now();
/** Ends such a plan, even when Razorpay's notice is late. */
async function endLapsed(workspaceId: string) {
  await db.update(workspaces).set({ billingStatus: "cancelled", cancelAtPeriodEnd: false })
    .where(and(eq(workspaces.id, workspaceId), eq(workspaces.billingStatus, "active"), eq(workspaces.cancelAtPeriodEnd, true), lt(workspaces.currentPeriodEnd, new Date())));
}
/** Fits the workspace's email IDs to its new plan (a trial's 50 a day goes up once a monthly plan starts). */
async function fitLimits(workspaceId: string, plan: PlanId) {
  // Loaded when needed: the accounts module imports this one.
  const { fitDailyLimits } = await import("../accounts/index.ts");
  await fitDailyLimits(workspaceId, plan);
}
/** An unpaid checkout opened again within this time reuses its subscription, which keeps the trial's promised end. */
const REUSE_MS = 60 * 60_000;

/** True when the workspace may connect email IDs and send campaigns. */
export async function canSend(workspaceId: string) {
  const [w] = await db.select({ status: workspaces.billingStatus, trialEndsAt: workspaces.trialEndsAt, cancelAtPeriodEnd: workspaces.cancelAtPeriodEnd, currentPeriodEnd: workspaces.currentPeriodEnd })
    .from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!w) return false;
  if (w.status === "active" && lapsed(w)) {
    await endLapsed(workspaceId);
    return false;
  }
  if (w.status === "active" || w.status === "manual") return true;
  // A trial keeps working a day past its end while Razorpay takes the first payment.
  return w.status === "trialing" && (!w.trialEndsAt || w.trialEndsAt.getTime() > Date.now() - 86_400_000);
}
export const NEEDS_PLAN = "Start your ₹1 trial or choose a plan on the Plan & billing page to connect email IDs and send campaigns.";

export async function summary(workspaceId: string) {
  let [w] = await db.select({
    plan: workspaces.plan, status: workspaces.billingStatus, subscriptionId: workspaces.subscriptionId, trialEndsAt: workspaces.trialEndsAt,
    currentPeriodEnd: workspaces.currentPeriodEnd, cancelAtPeriodEnd: workspaces.cancelAtPeriodEnd, pendingPlan: workspaces.pendingPlan,
  }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (w.status === "active" && lapsed(w)) {
    await endLapsed(workspaceId);
    w = { ...w, status: "cancelled", cancelAtPeriodEnd: false };
  }
  // The promo code the running plan started with, while the days it paid for last.
  const [promo] = w.subscriptionId
    ? await db.select({ code: promoRedemptions.code, percentOff: promoRedemptions.percentOff, endsAt: promoRedemptions.endsAt }).from(promoRedemptions)
      .where(and(eq(promoRedemptions.workspaceId, workspaceId), eq(promoRedemptions.subscriptionId, w.subscriptionId)))
    : [];
  return {
    ...w, promo: promo && promo.endsAt.getTime() > Date.now() ? promo : null,
    configured: config().configured, keyId: config().keyId, trialUsed: Boolean(w.trialEndsAt) || ["trialing", "active", "past_due", "cancelled"].includes(w.status),
  };
}

/** What a promo code costs when the plan starts: the plan's price for its days, less the discount. Razorpay needs ₹1 at least. */
export function promoPrice(plan: PlanId, promo: Pick<Promo, "percentOff" | "days">) {
  return Math.max(1, Math.round(((PLANS[plan].monthly * promo.days) / 30) * (100 - promo.percentOff) / 100));
}

/** Checks a promo code a customer typed. Each workspace can use a code once. */
export async function promoQuote(workspaceId: string, input: unknown): Promise<Promo | { error: string }> {
  const code = typeof input === "string" ? input.trim().toUpperCase() : "";
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return { error: "Enter a valid promo code." };
  const [p] = await db.select({ code: promoCodes.code, percentOff: promoCodes.percentOff, days: promoCodes.days, active: promoCodes.active }).from(promoCodes).where(eq(promoCodes.code, code));
  if (!p?.active) return { error: `The code ${code} doesn’t exist or has ended.` };
  const [used] = await db.select({ code: promoRedemptions.code }).from(promoRedemptions).where(and(eq(promoRedemptions.code, code), eq(promoRedemptions.workspaceId, workspaceId)));
  if (used) return { error: `This workspace has already used ${code}.` };
  return { code: p.code, percentOff: p.percentOff, days: p.days };
}

/** Notes that a workspace paid with a promo code, so it can't use the code again. */
async function redeem(workspaceId: string, sub: Sub) {
  const code = sub.notes?.promo, endsAt = paidUntil(sub);
  if (!code || !endsAt) return;
  const [p] = await db.select({ percentOff: promoCodes.percentOff }).from(promoCodes).where(eq(promoCodes.code, code));
  if (!p) return;
  await db.insert(promoRedemptions).values({ code, workspaceId, subscriptionId: sub.id, percentOff: p.percentOff, endsAt }).onConflictDoNothing();
}

/** What to tell the customer once a plan has switched on, or null for any other status. */
export function paidMessage(status: string) {
  return status === "trialing" ? `Your ${TRIAL_DAYS}-day trial has started.` : status === "active" ? "Payment received. Your plan is active." : null;
}

async function load(workspaceId: string) {
  const [w] = await db.select({
    id: workspaces.id, sub: workspaces.subscriptionId, status: workspaces.billingStatus, pendingPlan: workspaces.pendingPlan, trialEndsAt: workspaces.trialEndsAt,
    cancelAtPeriodEnd: workspaces.cancelAtPeriodEnd, currentPeriodEnd: workspaces.currentPeriodEnd,
  }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return w ?? null;
}
type Workspace = NonNullable<Awaited<ReturnType<typeof load>>>;

/**
 * Brings a workspace in line with one of its Razorpay subscriptions; true when it changed. The workspace's own
 * subscription moves its plan. Another one counts only once it's paid: a workspace without a running plan takes it on
 * (the customer paid, didn't see it go through, and tried again), and one that already has a plan cancels it.
 */
async function apply(w: Workspace, sub: Sub): Promise<boolean> {
  if (sub.notes?.workspace_id && sub.notes.workspace_id !== w.id) return false;
  const mine = w.sub === sub.id;
  if (!mine && (!isPaid(sub) || w.status === "manual")) return false;
  if (!mine && w.sub && (w.status === "active" || w.status === "trialing")) {
    await cancelSecond(w, sub);
    return false;
  }
  const plan = planFor(String(sub.plan_id ?? ""));
  const periodEnd = sub.current_end ? new Date(Number(sub.current_end) * 1000) : null;
  let set: Partial<typeof workspaces.$inferInsert> | null = null;
  switch (sub.status) {
    case "active":
      set = { billingStatus: "active", plan: plan ?? w.pendingPlan ?? TRIAL_PLAN, pendingPlan: null, ...(periodEnd && { currentPeriodEnd: periodEnd }) };
      break;
    case "authenticated":
      // Paid up front, and the plan charges later: a trial (₹1), or the days a promo code paid for. Other plans charge
      // at once and wait for "active". A trial only starts in a workspace that never had a plan.
      if (sub.notes?.trial === "yes") {
        if (w.status === "none") set = { billingStatus: "trialing", plan: "trial", trialEndsAt: w.trialEndsAt ?? trialEnd(sub) };
      } else if (sub.notes?.promo && w.status !== "active" && w.status !== "trialing") {
        set = { billingStatus: "active", plan: plan ?? w.pendingPlan ?? TRIAL_PLAN, pendingPlan: null, cancelAtPeriodEnd: false, currentPeriodEnd: paidUntil(sub) };
      }
      break;
    case "pending":
    case "halted":
      if (w.status === "active" || w.status === "trialing") set = { billingStatus: "past_due" };
      break;
    case "cancelled":
    case "completed":
    case "expired":
      // A plan cancelled to stop at the end of the time paid for keeps working until then.
      if (w.cancelAtPeriodEnd && w.currentPeriodEnd && w.currentPeriodEnd.getTime() > Date.now()) break;
      if (w.status === "active" || w.status === "trialing" || w.status === "past_due") set = { billingStatus: "cancelled", cancelAtPeriodEnd: false };
      break;
  }
  if (!set) return false;
  await db.update(workspaces).set(mine ? set : { ...set, subscriptionId: sub.id }).where(eq(workspaces.id, w.id));
  if (set.plan) await fitLimits(w.id, set.plan as PlanId);
  if (set.billingStatus === "active") await redeem(w.id, sub);
  return true;
}

/** A second subscription got paid for a workspace that already has a plan: the customer paid twice. */
async function cancelSecond(w: Workspace, sub: Sub) {
  if (sub.status !== "authenticated") {
    console.error(`Billing: workspace ${w.id} pays for two subscriptions, ${w.sub} and ${sub.id}. Cancel one in Razorpay and refund it.`);
    return;
  }
  // Only the upfront amount has been taken, and cancelling now stops every later charge.
  try {
    await razorpay("POST", `/subscriptions/${encodeURIComponent(sub.id)}/cancel`, { cancel_at_cycle_end: 0 });
    console.warn(`Billing: cancelled ${sub.id}, a second paid checkout for workspace ${w.id}, which already has ${w.sub}.`);
  } catch (e) {
    console.error(`Billing: couldn’t cancel ${sub.id}, a second paid checkout for workspace ${w.id}:`, (e as Error).message);
  }
}

/** This workspace's paid subscriptions from the last two weeks other than `except`, best first: running plans, then newest. */
async function paidElsewhere(workspaceId: string, except: string): Promise<Sub[]> {
  const from = Math.floor(Date.now() / 1000) - 14 * 86_400;
  const found: Sub[] = [];
  for (let skip = 0; skip < 300; skip += 100) {
    const items = ((await razorpay("GET", `/subscriptions?from=${from}&count=100&skip=${skip}`)).items ?? []) as Sub[];
    found.push(...items.filter((s) => s.notes?.workspace_id === workspaceId && s.id !== except && isPaid(s)));
    if (items.length < 100) break;
  }
  return found.sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || (b.created_at ?? 0) - (a.created_at ?? 0));
}

/** Asks Razorpay about the workspace's subscription and, with `deep`, its other recent ones. */
async function sync(workspaceId: string, deep: boolean): Promise<{ changed: boolean; current: Sub | null }> {
  if (!config().configured) return { changed: false, current: null };
  const w = await load(workspaceId);
  // Free plans set by an admin are left alone, and a running plan hears about changes from webhooks.
  if (!w?.sub || w.status === "manual" || (w.status === "active" && !w.pendingPlan)) return { changed: false, current: null };
  let current: Sub | null;
  try { current = await fetchSub(w.sub); } catch { return { changed: false, current: null }; }
  let changed = current ? await apply(w, current) : false;
  if (deep && !(current && isPaid(current))) {
    // The latest checkout isn't paid, but an earlier one may be.
    const others = await paidElsewhere(workspaceId, w.sub).catch(() => []);
    for (const sub of others) {
      const now = await load(workspaceId);
      if (now) changed = (await apply(now, sub)) || changed;
    }
  }
  return { changed, current };
}

/**
 * Brings a workspace in line with Razorpay, for a checkout confirmation or webhook that never arrived. Only asks when
 * the workspace is waiting on its subscription; never touches free plans set by an admin. Returns true when it changed.
 * `deep` also looks through the workspace's other recent subscriptions, for a payment made on an earlier checkout.
 */
export async function syncFromRazorpay(workspaceId: string, opts: { deep?: boolean } = {}) {
  return (await sync(workspaceId, Boolean(opts.deep))).changed;
}

export type Started = { subscriptionId: string; keyId: string; amount: number; description: string };

/**
 * Opens a checkout. With trial: ₹1 now, and the plan charges after TRIAL_DAYS. A payment on an earlier checkout that
 * never reached MailVayu switches the plan on instead (`paid`), and an unpaid checkout opened again soon after reuses
 * its subscription, so trying again never charges twice.
 */
export async function startCheckout(workspaceId: string, plan: unknown, trial: boolean, promoCode?: unknown): Promise<Started | { paid: true; done: string } | { error: string }> {
  const c = config();
  if (!c.configured) return { error: "Online payments aren’t switched on yet. Ask MailVayu support to set your plan." };
  // A trial always turns into the trial plan, whatever was clicked.
  const p = z.enum(SALE_PLAN_IDS).safeParse(trial ? TRIAL_PLAN : plan);
  if (!p.success) return { error: "Choose a plan." };
  const before = await summary(workspaceId);
  if (before.status === "active" || (before.status === "trialing" && before.subscriptionId)) return { error: "You already have a plan. Change it below instead." };
  if (trial && before.trialUsed) return { error: "This workspace has already used its trial. Choose a plan to continue." };
  // A promo code is for a plan; the trial already costs ₹1.
  let promo: Promo | null = null;
  if (!trial && promoCode) {
    const q = await promoQuote(workspaceId, promoCode);
    if ("error" in q) return q;
    promo = q;
  }
  const { current } = await sync(workspaceId, true);
  const s = await summary(workspaceId);
  const done = s.status !== before.status && paidMessage(s.status);
  if (done) return { paid: true, done };

  const { name, monthly } = PLANS[p.data];
  // A trial or a promo code is paid now, and the monthly price starts after its days.
  const upFront = trial ? { days: TRIAL_DAYS, rupees: 1, item: `${TRIAL_DAYS}-day trial` }
    : promo ? { days: promo.days, rupees: promoPrice(p.data, promo), item: `${promo.code}: ${promo.percentOff}% off for ${promo.days} days` } : null;
  const open = (id: string): Started => ({
    subscriptionId: id, keyId: c.keyId, amount: (upFront?.rupees ?? monthly) * 100,
    description: trial ? `${TRIAL_DAYS}-day trial for ₹1, then ${name} at ${inr(monthly)} a month`
      : promo ? `${name}: ${promo.percentOff}% off for ${promo.days} days (${inr(upFront!.rupees)} now), then ${inr(monthly)} a month`
      : `${name} plan, ${inr(monthly)} a month`,
  });
  const wanted = trial ? "yes" : "no";
  if (current?.status === "created" && current.plan_id === c.planIds[p.data] && current.notes?.trial === wanted && current.notes?.workspace_id === workspaceId
    && (current.notes?.promo ?? "") === (promo?.code ?? "") && (current.created_at ?? 0) * 1000 > Date.now() - REUSE_MS) {
    if (s.pendingPlan !== p.data) await db.update(workspaces).set({ pendingPlan: p.data }).where(eq(workspaces.id, workspaceId));
    return open(current.id);
  }
  const sub = await razorpay("POST", "/subscriptions", {
    plan_id: c.planIds[p.data], total_count: 120, quantity: 1, customer_notify: 1,
    notes: { workspace_id: workspaceId, plan: p.data, trial: wanted, ...(promo && { promo: promo.code }) },
    ...(upFront ? { start_at: Math.floor(Date.now() / 1000) + upFront.days * 86_400, addons: [{ item: { name: upFront.item, amount: upFront.rupees * 100, currency: "INR" } }] } : {}),
  });
  await db.update(workspaces).set({ subscriptionId: String(sub.id), pendingPlan: p.data }).where(eq(workspaces.id, workspaceId));
  return open(String(sub.id));
}

/** Checks the checkout result Razorpay handed the browser. The signature proves the payment, even before Razorpay's own status catches up. */
export async function confirmCheckout(workspaceId: string, input: { paymentId?: unknown; subscriptionId?: unknown; signature?: unknown }): Promise<Result> {
  const c = config();
  const parsed = z.object({ paymentId: z.string().min(1).max(100), subscriptionId: z.string().min(1).max(100), signature: z.string().min(1).max(200) }).safeParse(input);
  if (!parsed.success) return { error: "The payment details were incomplete." };
  const { paymentId, subscriptionId, signature } = parsed.data;
  const w = await load(workspaceId);
  if (!w || w.sub !== subscriptionId) return { error: "This payment isn’t for this workspace." };
  if (!same(hmac(c.keySecret, `${paymentId}|${subscriptionId}`), signature)) return { error: "We couldn’t verify this payment. If money was taken, contact support." };
  const sub = await fetchSub(subscriptionId);
  if (!sub) return { error: "Razorpay doesn’t know this payment. If money was taken, contact support." };
  await recordPayment(workspaceId, paymentId);
  const trial = sub.notes?.trial === "yes";
  await db.update(workspaces).set(trial
    ? { billingStatus: "trialing", plan: "trial", trialEndsAt: w.trialEndsAt ?? trialEnd(sub) }
    : {
      billingStatus: "active", plan: planFor(String(sub.plan_id ?? "")) ?? w.pendingPlan ?? TRIAL_PLAN, pendingPlan: null, cancelAtPeriodEnd: false,
      // With a promo code, the plan is paid until its days end; otherwise until the end of this month.
      currentPeriodEnd: sub.notes?.promo ? paidUntil(sub) : sub.current_end ? new Date(Number(sub.current_end) * 1000) : null,
    }).where(eq(workspaces.id, workspaceId));
  await fitLimits(workspaceId, trial ? "trial" : planFor(String(sub.plan_id ?? "")) ?? w.pendingPlan ?? TRIAL_PLAN);
  if (!trial) await redeem(workspaceId, sub);
  return { done: paidMessage(trial ? "trialing" : "active") ?? "" };
}

export async function cancel(workspaceId: string): Promise<Result> {
  const s = await summary(workspaceId);
  if (!s.subscriptionId || !["trialing", "active", "past_due"].includes(s.status)) return { error: "There’s no subscription to cancel." };
  if (s.cancelAtPeriodEnd) return { error: "This plan is already cancelled. It stops at the end of the time paid for." };
  const sub = await fetchSub(s.subscriptionId);
  if (!sub) {
    // Razorpay has no such subscription with these keys, so nothing can be charged: end it here.
    await db.update(workspaces).set({ billingStatus: "cancelled", cancelAtPeriodEnd: false, subscriptionId: null }).where(eq(workspaces.id, workspaceId));
    return { done: "This plan isn’t in Razorpay any more (it may have been bought in test mode), so it’s cancelled here. Nothing more will be charged." };
  }
  // A trial or an unpaid plan ends now. A paid plan stops at the end of the time paid for; before its first monthly
  // charge (the days a promo code paid for) Razorpay has no billing cycle to finish, so it stops charging at once.
  const endsNow = s.status !== "active";
  const beforeFirstCharge = sub.status === "authenticated" || sub.status === "created";
  await razorpay("POST", `/subscriptions/${encodeURIComponent(s.subscriptionId)}/cancel`, { cancel_at_cycle_end: endsNow || beforeFirstCharge ? 0 : 1 });
  await db.update(workspaces).set(endsNow ? { billingStatus: "cancelled", cancelAtPeriodEnd: false } : { cancelAtPeriodEnd: true }).where(eq(workspaces.id, workspaceId));
  if (endsNow) return { done: "Cancelled. You won’t be charged." };
  return { done: beforeFirstCharge ? `Cancelled. Your plan works until ${day(s.currentPeriodEnd)}, and you won’t be charged again.` : "Your plan stays active until the end of this month, then stops. You won’t be charged again." };
}

export async function changePlan(workspaceId: string, plan: unknown): Promise<Result> {
  const p = z.enum(SALE_PLAN_IDS).safeParse(plan);
  if (!p.success) return { error: "Choose a plan." };
  const s = await summary(workspaceId);
  if (!s.subscriptionId || s.status !== "active") return { error: "You can change plans once your subscription is active." };
  if (s.plan === p.data) return { error: `You’re already on ${PLANS[p.data].name}.` };
  await razorpay("PATCH", `/subscriptions/${s.subscriptionId}`, { plan_id: config().planIds[p.data], schedule_change_at: "now", customer_notify: 1 });
  await db.update(workspaces).set({ plan: p.data }).where(eq(workspaces.id, workspaceId));
  await fitLimits(workspaceId, p.data);
  return { done: `Switched to ${PLANS[p.data].name}. Razorpay adjusts the charge for the rest of the month.` };
}

/** A payment is refunded when the plan is cancelled within this many hours of it (the refund policy). */
export const REFUND_HOURS = 24;

/** Remembers a payment a workspace made, so it can be found for a refund. */
async function recordPayment(workspaceId: string, paymentId: string) {
  if (/^pay_\w{6,40}$/.test(paymentId)) await db.insert(billingEvents).values({ id: paymentId, type: "payment", workspaceId }).onConflictDoNothing();
}

export type Refundable = { id: string; rupees: number; at: Date };

/**
 * The workspace's payments since `since` that can still be refunded, newest first: those on its subscription's
 * invoices, and those MailVayu saw at checkout or in a webhook.
 */
export async function refundablePayments(workspaceId: string, since: Date): Promise<Refundable[]> {
  if (!config().configured) return [];
  const w = await load(workspaceId);
  const ids = new Set<string>();
  if (w?.sub) {
    const list = (await razorpay("GET", `/invoices?subscription_id=${encodeURIComponent(w.sub)}&count=100`).catch(() => null)) as { items?: { payment_id?: string; status?: string; paid_at?: number }[] } | null;
    const invoices = list?.items ?? [];
    for (const i of invoices) if (i.status === "paid" && i.payment_id && (i.paid_at ?? 0) * 1000 >= since.getTime()) ids.add(i.payment_id);
  }
  const seen = await db.select({ id: billingEvents.id }).from(billingEvents)
    .where(and(eq(billingEvents.workspaceId, workspaceId), eq(billingEvents.type, "payment"), gte(billingEvents.createdAt, new Date(since.getTime() - 3_600_000))));
  for (const p of seen) ids.add(p.id);
  const out: Refundable[] = [];
  for (const id of ids) {
    const p = (await razorpay("GET", `/payments/${encodeURIComponent(id)}`).catch(() => null)) as { id: string; amount: number; amount_refunded?: number; status: string; created_at: number } | null;
    if (!p || p.status !== "captured" || p.created_at * 1000 < since.getTime()) continue;
    const left = p.amount - (p.amount_refunded ?? 0);
    if (left > 0) out.push({ id: p.id, rupees: left / 100, at: new Date(p.created_at * 1000) });
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

/**
 * Ends a plan now and refunds what it paid since `since`, for a cancellation asked for within REFUND_HOURS of a
 * payment. `ref` names the request, so asking twice never refunds twice.
 */
export async function cancelAndRefund(workspaceId: string, since: Date, ref: string): Promise<{ refunded: number; failed: string[] }> {
  const payments = await refundablePayments(workspaceId, since);
  const s = await summary(workspaceId);
  if (s.subscriptionId) {
    const sub = await fetchSub(s.subscriptionId);
    if (sub && !["cancelled", "completed", "expired"].includes(sub.status)) await razorpay("POST", `/subscriptions/${encodeURIComponent(s.subscriptionId)}/cancel`, { cancel_at_cycle_end: 0 });
  }
  await db.update(workspaces).set({ billingStatus: "cancelled", cancelAtPeriodEnd: false })
    .where(and(eq(workspaces.id, workspaceId), inArray(workspaces.billingStatus, ["active", "trialing", "past_due"])));
  let refunded = 0;
  const failed: string[] = [];
  for (const p of payments) {
    try {
      const r = await razorpay("POST", `/payments/${encodeURIComponent(p.id)}/refund`, { amount: Math.round(p.rupees * 100), speed: "normal", notes: { workspace_id: workspaceId, reason: ref } },
        { "X-Refund-Idempotency": `${ref}-${p.id}`.replace(/[^\w-]/g, "").slice(0, 100) });
      await db.insert(billingEvents).values({ id: String(r.id), type: "refund", workspaceId }).onConflictDoNothing();
      refunded += p.rupees;
    } catch (e) {
      failed.push(`${inr(p.rupees)} (${p.id}): ${(e as Error).message}`);
    }
  }
  return { refunded, failed };
}

/** Notes when webhooks last arrived, and when one was refused, for the admin overview. */
const beat = (name: string) => db.insert(heartbeats).values({ name, at: new Date() }).onConflictDoUpdate({ target: heartbeats.name, set: { at: new Date() } });

/** Handles a Razorpay webhook. Returns the HTTP status to answer with. */
export async function webhook(rawBody: string, signature: string | null, eventId: string | null) {
  const c = config();
  if (!c.webhookSecret || !signature) return 400;
  if (!same(hmac(c.webhookSecret, rawBody), signature)) {
    // Signed, but not with this secret: the webhook's secret in Razorpay doesn't match RAZORPAY_WEBHOOK_SECRET.
    console.error("Razorpay webhook refused: its signature doesn’t match RAZORPAY_WEBHOOK_SECRET.");
    await beat("razorpay_webhook_refused");
    return 400;
  }
  await beat("razorpay_webhook");
  let event: { event?: string; payload?: { subscription?: { entity?: Sub }; payment?: { entity?: { id?: string } } } };
  try { event = JSON.parse(rawBody); } catch { return 400; }
  const sub = event.payload?.subscription?.entity;
  if (!sub?.id || typeof event.event !== "string") return 200;
  const notes = sub.notes ?? {};
  const [found] = await db.select({ id: workspaces.id }).from(workspaces)
    .where(z.uuid().safeParse(notes.workspace_id).success ? eq(workspaces.id, notes.workspace_id) : eq(workspaces.subscriptionId, String(sub.id)));
  if (!found) return 200;
  const paymentId = event.payload?.payment?.entity?.id;
  if (paymentId) await recordPayment(found.id, paymentId);
  // Each event is handled once, even when Razorpay delivers it again.
  const id = eventId ?? `${event.event}:${sub.id}:${String(sub.current_end ?? "")}:${String(sub.status ?? "")}`;
  const [seen] = await db.select({ id: billingEvents.id }).from(billingEvents).where(eq(billingEvents.id, id));
  if (seen) return 200;
  // Webhooks can arrive late or out of order, so act on the subscription as Razorpay has it now. When Razorpay can't be
  // reached this throws: the webhook gets an error, and Razorpay sends it again later.
  const current = await fetchSub(String(sub.id));
  await db.insert(billingEvents).values({ id, type: event.event, workspaceId: found.id }).onConflictDoNothing();
  const w = await load(found.id);
  if (w && current) await apply(w, current);
  return 200;
}
