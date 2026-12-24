// Billing through Razorpay Subscriptions.
//
// Trial: the customer pays ₹1 now (an add-on on the first invoice) and sets up auto-pay (card or UPI AutoPay
// mandate). The Pro plan starts charging after TRIAL_DAYS and renews monthly until cancelled. Razorpay sends
// the pre-debit notice before each charge, as RBI rules require.
//
// The browser never decides the outcome: the checkout result is checked with Razorpay's signature, and the
// lasting state comes from signed webhooks, each handled once.
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import * as z from "zod";
import { db } from "../db/index.ts";
import { billingEvents, workspaces } from "../db/schema.ts";
import { PLANS, SALE_PLAN_IDS, TRIAL_DAYS, TRIAL_PLAN, type SalePlanId } from "../plans.ts";

export type Result = { error?: string; done?: string };
type Paid = SalePlanId;

export function config() {
  const env = process.env;
  const planIds: Record<Paid, string> = { starter: env.RAZORPAY_PLAN_STARTER ?? "", growth: env.RAZORPAY_PLAN_GROWTH ?? "", pro: env.RAZORPAY_PLAN_PRO ?? "", max: env.RAZORPAY_PLAN_MAX ?? "" };
  const keyId = env.RAZORPAY_KEY_ID ?? "", keySecret = env.RAZORPAY_KEY_SECRET ?? "", webhookSecret = env.RAZORPAY_WEBHOOK_SECRET ?? "";
  return { keyId, keySecret, webhookSecret, planIds, api: (env.RAZORPAY_API_BASE ?? "https://api.razorpay.com/v1").replace(/\/$/, ""), configured: Boolean(keyId && keySecret && webhookSecret && Object.values(planIds).every(Boolean)) };
}
const planFor = (razorpayPlanId: string) => (Object.entries(config().planIds).find(([, id]) => id === razorpayPlanId)?.[0] ?? null) as Paid | null;

async function razorpay(method: "GET" | "POST" | "PATCH", path: string, body?: unknown) {
  const c = config();
  const res = await fetch(`${c.api}${path}`, {
    method, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000),
    headers: { "Content-Type": "application/json", Authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString("base64")}` },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { description?: string } };
  if (!res.ok) {
    const message = res.status >= 500 ? `Razorpay isn’t responding right now (${res.status}). Please try again in a few minutes.` : data.error?.description ?? `Razorpay ${res.status}`;
    throw Object.assign(new Error(message), { code: "RAZORPAY", status: res.status });
  }
  return data;
}

/**
 * What Razorpay knows about a subscription with the current keys: its status, "missing" when these keys don't know it
 * (for example one made in test mode before going live), or null when Razorpay can't be reached.
 */
export async function subscriptionStatus(id: string): Promise<string | null> {
  try {
    return String((await razorpay("GET", `/subscriptions/${id}`)).status ?? "unknown");
  } catch (e) {
    const status = (e as { status?: number }).status ?? 0;
    return status >= 400 && status < 500 ? "missing" : null;
  }
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hmac = (secret: string, value: string) => createHmac("sha256", secret).update(value).digest("hex");

/** True when the workspace may connect email IDs and send campaigns. */
export async function canSend(workspaceId: string) {
  const [w] = await db.select({ status: workspaces.billingStatus, trialEndsAt: workspaces.trialEndsAt }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!w) return false;
  if (w.status === "active" || w.status === "manual") return true;
  // A trial keeps working a day past its end while Razorpay takes the first payment.
  return w.status === "trialing" && (!w.trialEndsAt || w.trialEndsAt.getTime() > Date.now() - 86_400_000);
}
export const NEEDS_PLAN = "Start your ₹1 trial or choose a plan on the Billing page to connect email IDs and send campaigns.";

export async function summary(workspaceId: string) {
  const [w] = await db.select({
    plan: workspaces.plan, status: workspaces.billingStatus, subscriptionId: workspaces.subscriptionId, trialEndsAt: workspaces.trialEndsAt,
    currentPeriodEnd: workspaces.currentPeriodEnd, cancelAtPeriodEnd: workspaces.cancelAtPeriodEnd, pendingPlan: workspaces.pendingPlan,
  }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return { ...w, configured: config().configured, keyId: config().keyId, trialUsed: Boolean(w.trialEndsAt) || ["trialing", "active", "past_due", "cancelled"].includes(w.status) };
}

/** Creates a Razorpay subscription for the checkout. With trial: ₹1 now, the plan charges after TRIAL_DAYS. */
export async function startCheckout(workspaceId: string, plan: unknown, trial: boolean) {
  const c = config();
  if (!c.configured) return { error: "Online payments aren’t switched on yet. Ask MailVayu support to set your plan." };
  // A trial always turns into the trial plan, whatever was clicked.
  const p = z.enum(SALE_PLAN_IDS).safeParse(trial ? TRIAL_PLAN : plan);
  if (!p.success) return { error: "Choose a plan." };
  const s = await summary(workspaceId);
  if (s.status === "active" || (s.status === "trialing" && s.subscriptionId)) return { error: "You already have a plan. Change it below instead." };
  if (trial && s.trialUsed) return { error: "This workspace has already used its trial. Choose a plan to continue." };
  const sub = await razorpay("POST", "/subscriptions", {
    plan_id: c.planIds[p.data], total_count: 120, quantity: 1, customer_notify: 1,
    notes: { workspace_id: workspaceId, plan: p.data, trial: trial ? "yes" : "no" },
    ...(trial ? { start_at: Math.floor(Date.now() / 1000) + TRIAL_DAYS * 86_400, addons: [{ item: { name: `${TRIAL_DAYS}-day trial`, amount: 100, currency: "INR" } }] } : {}),
  });
  await db.update(workspaces).set({ subscriptionId: String(sub.id), pendingPlan: p.data }).where(eq(workspaces.id, workspaceId));
  return { subscriptionId: String(sub.id), keyId: c.keyId, amount: trial ? 100 : PLANS[p.data].monthly * 100 };
}

/** Checks the checkout result Razorpay handed the browser. */
export async function confirmCheckout(workspaceId: string, input: { paymentId?: unknown; subscriptionId?: unknown; signature?: unknown }): Promise<Result> {
  const c = config();
  const parsed = z.object({ paymentId: z.string().min(1).max(100), subscriptionId: z.string().min(1).max(100), signature: z.string().min(1).max(200) }).safeParse(input);
  if (!parsed.success) return { error: "The payment details were incomplete." };
  const { paymentId, subscriptionId, signature } = parsed.data;
  const [w] = await db.select({ subscriptionId: workspaces.subscriptionId, pendingPlan: workspaces.pendingPlan }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!w || w.subscriptionId !== subscriptionId) return { error: "This payment isn’t for this workspace." };
  if (!same(hmac(c.keySecret, `${paymentId}|${subscriptionId}`), signature)) return { error: "We couldn’t verify this payment. If money was taken, contact support." };
  const sub = await razorpay("GET", `/subscriptions/${subscriptionId}`);
  const trial = (sub.notes as Record<string, string> | undefined)?.trial === "yes";
  await db.update(workspaces).set(trial
    ? { billingStatus: "trialing", plan: "trial", trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000) }
    : { billingStatus: "active", plan: w.pendingPlan ?? TRIAL_PLAN, pendingPlan: null, currentPeriodEnd: sub.current_end ? new Date(Number(sub.current_end) * 1000) : null }).where(eq(workspaces.id, workspaceId));
  return { done: trial ? `Your ${TRIAL_DAYS}-day trial has started.` : "Payment received. Your plan is active." };
}

export async function cancel(workspaceId: string): Promise<Result> {
  const s = await summary(workspaceId);
  if (!s.subscriptionId || !["trialing", "active", "past_due"].includes(s.status)) return { error: "There’s no subscription to cancel." };
  // During the trial nothing has been billed for the plan yet, so it ends now; otherwise at the end of the paid month.
  const now = s.status !== "active";
  try {
    await razorpay("POST", `/subscriptions/${s.subscriptionId}/cancel`, { cancel_at_cycle_end: now ? 0 : 1 });
  } catch (e) {
    if ((await subscriptionStatus(s.subscriptionId)) !== "missing") throw e;
    // Razorpay has no such subscription with these keys, so nothing can be charged: end it here.
    await db.update(workspaces).set({ billingStatus: "cancelled", cancelAtPeriodEnd: false, subscriptionId: null }).where(eq(workspaces.id, workspaceId));
    return { done: "This plan isn’t in Razorpay any more (it may have been bought in test mode), so it’s cancelled here. Nothing more will be charged." };
  }
  await db.update(workspaces).set(now ? { billingStatus: "cancelled", cancelAtPeriodEnd: false } : { cancelAtPeriodEnd: true }).where(eq(workspaces.id, workspaceId));
  return { done: now ? "Cancelled. You won’t be charged." : "Your plan stays active until the end of this month, then stops. You won’t be charged again." };
}

export async function changePlan(workspaceId: string, plan: unknown): Promise<Result> {
  const p = z.enum(SALE_PLAN_IDS).safeParse(plan);
  if (!p.success) return { error: "Choose a plan." };
  const s = await summary(workspaceId);
  if (!s.subscriptionId || s.status !== "active") return { error: "You can change plans once your subscription is active." };
  if (s.plan === p.data) return { error: `You’re already on ${PLANS[p.data].name}.` };
  await razorpay("PATCH", `/subscriptions/${s.subscriptionId}`, { plan_id: config().planIds[p.data], schedule_change_at: "now", customer_notify: 1 });
  await db.update(workspaces).set({ plan: p.data }).where(eq(workspaces.id, workspaceId));
  return { done: `Switched to ${PLANS[p.data].name}. Razorpay adjusts the charge for the rest of the month.` };
}

/** Handles a Razorpay webhook. Returns the HTTP status to answer with. */
/**
 * Brings a workspace in line with its Razorpay subscription. A missed checkout confirmation (the customer closed the
 * tab) or a webhook that never arrived would otherwise leave a paid plan switched off. Only asks Razorpay when the
 * workspace is waiting on its subscription; never touches free plans set by an admin. Returns true when it changed.
 */
export async function syncFromRazorpay(workspaceId: string): Promise<boolean> {
  if (!config().configured) return false;
  const [w] = await db.select({ sub: workspaces.subscriptionId, status: workspaces.billingStatus, pendingPlan: workspaces.pendingPlan, trialEndsAt: workspaces.trialEndsAt })
    .from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!w?.sub || w.status === "manual" || (w.status === "active" && !w.pendingPlan)) return false;
  let sub: Record<string, unknown>;
  try { sub = await razorpay("GET", `/subscriptions/${w.sub}`); } catch { return false; }
  const notes = (sub.notes ?? {}) as Record<string, string>;
  if (notes.workspace_id && notes.workspace_id !== workspaceId) return false;
  const status = String(sub.status ?? "");
  const plan = planFor(String(sub.plan_id ?? ""));
  const periodEnd = sub.current_end ? new Date(Number(sub.current_end) * 1000) : null;
  let set: Partial<typeof workspaces.$inferInsert> | null = null;
  if (status === "active") {
    set = { billingStatus: "active", plan: plan ?? w.pendingPlan ?? TRIAL_PLAN, pendingPlan: null, ...(periodEnd && { currentPeriodEnd: periodEnd }) };
  } else if (status === "authenticated" && notes.trial === "yes" && w.status !== "trialing") {
    set = { billingStatus: "trialing", plan: "trial", trialEndsAt: w.trialEndsAt ?? new Date(Date.now() + TRIAL_DAYS * 86_400_000) };
  } else if ((status === "pending" || status === "halted") && w.status === "active") {
    set = { billingStatus: "past_due" };
  } else if (["cancelled", "completed", "expired"].includes(status) && ["active", "trialing", "past_due"].includes(w.status)) {
    set = { billingStatus: "cancelled", cancelAtPeriodEnd: false };
  }
  if (!set) return false;
  await db.update(workspaces).set(set).where(eq(workspaces.id, workspaceId));
  return true;
}

export async function webhook(rawBody: string, signature: string | null, eventId: string | null) {
  const c = config();
  if (!c.webhookSecret || !signature || !same(hmac(c.webhookSecret, rawBody), signature)) return 400;
  let event: { event?: string; payload?: { subscription?: { entity?: Record<string, unknown> } } };
  try { event = JSON.parse(rawBody); } catch { return 400; }
  const sub = event.payload?.subscription?.entity;
  if (!sub || typeof event.event !== "string") return 200;
  const notes = (sub.notes ?? {}) as Record<string, string>;
  const [w] = await db.select({ id: workspaces.id }).from(workspaces)
    .where(z.uuid().safeParse(notes.workspace_id).success ? eq(workspaces.id, notes.workspace_id) : eq(workspaces.subscriptionId, String(sub.id)));
  if (!w) return 200;
  // Each event is handled once, even when Razorpay delivers it again.
  const id = eventId ?? `${event.event}:${sub.id}:${String(sub.current_end ?? "")}:${String(sub.status ?? "")}`;
  const [fresh] = await db.insert(billingEvents).values({ id, type: event.event, workspaceId: w.id }).onConflictDoNothing().returning({ id: billingEvents.id });
  if (!fresh) return 200;

  const plan = planFor(String(sub.plan_id ?? ""));
  const periodEnd = sub.current_end ? new Date(Number(sub.current_end) * 1000) : null;
  const set: Partial<typeof workspaces.$inferInsert> = {};
  switch (event.event) {
    case "subscription.authenticated":
      if (notes.trial === "yes") Object.assign(set, { billingStatus: "trialing", plan: "trial", subscriptionId: String(sub.id), trialEndsAt: sql`coalesce(${workspaces.trialEndsAt}, now() + make_interval(days => ${TRIAL_DAYS}))` });
      break;
    case "subscription.activated":
    case "subscription.charged":
    case "subscription.resumed":
      Object.assign(set, { billingStatus: "active", subscriptionId: String(sub.id), pendingPlan: null, ...(plan && { plan }), ...(periodEnd && { currentPeriodEnd: periodEnd }) });
      break;
    case "subscription.updated":
      if (plan) Object.assign(set, { plan });
      break;
    case "subscription.pending":
    case "subscription.halted":
      Object.assign(set, { billingStatus: "past_due" });
      break;
    case "subscription.cancelled":
    case "subscription.completed":
      Object.assign(set, { billingStatus: "cancelled", cancelAtPeriodEnd: false });
      break;
  }
  if (Object.keys(set).length) await db.update(workspaces).set(set).where(and(eq(workspaces.id, w.id)));
  return 200;
}
