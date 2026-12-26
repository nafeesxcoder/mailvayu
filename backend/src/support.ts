// Help requests. Customers write from Support in the app, MailVayu answers from the owner console, and each side hears
// about new messages by email. Cancelling a plan goes through here too: support can cancel it at the end of the time
// paid for, or now with a refund of payments made within REFUND_HOURS before the request.
import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import * as z from "zod";
import { audit, guard, type Viewer } from "./admin.ts";
import { cancel, cancelAndRefund, refundablePayments, REFUND_HOURS, summary } from "./billing/index.ts";
import { db } from "./db/index.ts";
import { campaignRecipients, supportMessages, supportRequests, users, workspaces } from "./db/schema.ts";
import { appUrl, sendAccountMail } from "./mail.ts";

export type Result = { error?: string; done?: string; id?: string };
export const SUPPORT_TOPICS = { billing: "Plan or payment", cancel: "Cancel my plan", email_ids: "Email IDs", sending: "Sending emails", other: "Something else" } as const;
export type Topic = keyof typeof SUPPORT_TOPICS;
/** What the customer sees for each status. */
export const STATUS_FOR_CUSTOMER = { open: "Waiting for reply", answered: "Replied", closed: "Closed" } as const;
/** The person asking, and their workspace. */
export type Asker = { userId: string; email: string; name: string; workspaceId: string; role: "owner" | "admin" | "member" };

const LIVE = ["active", "trialing", "past_due"];
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const text = z.string().trim().min(2, "Write a few words.").max(5000, "Keep it under 5,000 characters.");
const isId = (v: unknown): v is string => z.uuid().safeParse(v).success;

/** Emails MailVayu support about a request: SITE_NOTIFY_EMAIL, or else every platform admin. */
async function tellSupport(subject: string, body: string, id: string) {
  const to = process.env.SITE_NOTIFY_EMAIL ? [process.env.SITE_NOTIFY_EMAIL]
    : (await db.select({ email: users.email }).from(users).where(eq(users.isPlatformAdmin, true))).map((u) => u.email);
  await Promise.all(to.map((email) => sendAccountMail({
    to: email, subject, text: body, button: "Open in admin", url: appUrl(`/admin/support/${id}`),
    after: "Reply from the owner console. The customer gets your reply by email.",
  }).catch(() => {})));
}

async function thread(requestId: string) {
  return db.select({ id: supportMessages.id, staff: supportMessages.staff, body: supportMessages.body, createdAt: supportMessages.createdAt, author: users.name })
    .from(supportMessages).leftJoin(users, eq(users.id, supportMessages.userId))
    .where(eq(supportMessages.requestId, requestId)).orderBy(supportMessages.createdAt);
}

/* ---------- customers ---------- */

/** Opens a request. Cancelling needs the owner or an admin and a plan to cancel, and one cancel request at a time. */
export async function openRequest(asker: Asker, input: { topic?: unknown; message?: unknown }): Promise<Result> {
  const topic = z.enum(Object.keys(SUPPORT_TOPICS) as [Topic, ...Topic[]]).safeParse(input.topic);
  if (!topic.success) return { error: "Choose what you need help with." };
  let message = typeof input.message === "string" ? input.message : "";
  if (topic.data === "cancel") {
    if (asker.role === "member") return { error: "Only the workspace owner or an admin can cancel the plan. Ask them, or write to us about something else." };
    const s = await summary(asker.workspaceId);
    if (!s.subscriptionId || !LIVE.includes(s.status)) return { error: "There’s no plan or trial to cancel." };
    const [waiting] = await db.select({ id: supportRequests.id }).from(supportRequests)
      .where(and(eq(supportRequests.workspaceId, asker.workspaceId), eq(supportRequests.topic, "cancel"), inArray(supportRequests.status, ["open", "answered"])));
    if (waiting) return { error: "You’ve already asked to cancel. We’ll reply on that request.", id: waiting.id };
    if (!message.trim()) message = "Please cancel my plan.";
  }
  const body = text.safeParse(message);
  if (!body.success) return { error: body.error.issues[0].message };
  // A handful waiting at once is plenty, and stops the form being used to flood support.
  const [{ n }] = await db.select({ n: count() }).from(supportRequests).where(and(eq(supportRequests.workspaceId, asker.workspaceId), eq(supportRequests.status, "open")));
  if (n >= 10) return { error: "You have 10 requests waiting for a reply. Add to one of them instead." };
  const id = await db.transaction(async (tx) => {
    const [r] = await tx.insert(supportRequests).values({ workspaceId: asker.workspaceId, userId: asker.userId, topic: topic.data }).returning({ id: supportRequests.id });
    await tx.insert(supportMessages).values({ requestId: r.id, userId: asker.userId, body: body.data });
    return r.id;
  });
  await tellSupport(`Support: ${SUPPORT_TOPICS[topic.data]} from ${asker.email}`, `${asker.name} <${asker.email}> wrote: ${body.data.slice(0, 800)}`, id);
  return { done: topic.data === "cancel" ? "We’ve got your request to cancel. We’ll reply within one working day." : "Sent. We’ll reply within one working day.", id };
}

/** The workspace's requests, newest activity first. */
export async function myRequests(workspaceId: string) {
  return db.select({
    id: supportRequests.id, topic: supportRequests.topic, status: supportRequests.status, createdAt: supportRequests.createdAt, updatedAt: supportRequests.updatedAt,
    // The outer column is named in full: Drizzle leaves it unqualified in a one-table query.
    first: sql<string>`(select m.body from support_messages m where m.request_id = "support_requests"."id" order by m.created_at limit 1)`,
  }).from(supportRequests).where(eq(supportRequests.workspaceId, workspaceId)).orderBy(desc(supportRequests.updatedAt)).limit(100);
}

/** One request and its conversation, only for its own workspace. */
export async function requestFor(workspaceId: string, id: unknown) {
  if (!isId(id)) return null;
  const [r] = await db.select().from(supportRequests).where(and(eq(supportRequests.id, id), eq(supportRequests.workspaceId, workspaceId)));
  return r ? { ...r, messages: await thread(r.id) } : null;
}

/** Adds to a request, which opens it again for support. */
export async function replyAsCustomer(asker: Asker, id: unknown, message: unknown): Promise<Result> {
  const r = await requestFor(asker.workspaceId, id);
  if (!r) return { error: "This request no longer exists." };
  const body = text.safeParse(message);
  if (!body.success) return { error: body.error.issues[0].message };
  await db.insert(supportMessages).values({ requestId: r.id, userId: asker.userId, body: body.data });
  await db.update(supportRequests).set({ status: "open", updatedAt: new Date() }).where(eq(supportRequests.id, r.id));
  await tellSupport(`Support: ${asker.email} replied`, `${asker.name} <${asker.email}> wrote: ${body.data.slice(0, 800)}`, r.id);
  return { done: "Sent. We’ll reply within one working day.", id: r.id };
}

/* ---------- MailVayu support (platform admins) ---------- */

export async function supportInbox(viewer: Viewer, show: "open" | "answered" | "closed" | "all") {
  guard(viewer);
  const [rows, counts] = await Promise.all([
    db.select({
      id: supportRequests.id, topic: supportRequests.topic, status: supportRequests.status, updatedAt: supportRequests.updatedAt,
      workspaceId: supportRequests.workspaceId, workspace: workspaces.name, email: users.email, name: users.name,
      last: sql<string>`(select m.body from support_messages m where m.request_id = "support_requests"."id" order by m.created_at desc limit 1)`,
    }).from(supportRequests).innerJoin(workspaces, eq(workspaces.id, supportRequests.workspaceId)).leftJoin(users, eq(users.id, supportRequests.userId))
      .where(show === "all" ? undefined : eq(supportRequests.status, show)).orderBy(desc(supportRequests.updatedAt)).limit(200),
    db.select({ status: supportRequests.status, n: count() }).from(supportRequests).groupBy(supportRequests.status),
  ]);
  return { rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Record<string, number> };
}

/** How many requests wait for MailVayu, for the owner console's menu. */
export async function supportWaiting(viewer: Viewer) {
  guard(viewer);
  const [{ n }] = await db.select({ n: count() }).from(supportRequests).where(eq(supportRequests.status, "open"));
  return n;
}

async function staffRequest(id: unknown) {
  if (!isId(id)) return null;
  const [r] = await db.select({
    id: supportRequests.id, workspaceId: supportRequests.workspaceId, topic: supportRequests.topic, status: supportRequests.status, createdAt: supportRequests.createdAt,
    workspace: workspaces.name, email: users.email, name: users.name,
  }).from(supportRequests).innerJoin(workspaces, eq(workspaces.id, supportRequests.workspaceId)).leftJoin(users, eq(users.id, supportRequests.userId))
    .where(eq(supportRequests.id, id));
  return r ?? null;
}

/**
 * A request with what support needs to answer it: the conversation, the plan, the payments made within REFUND_HOURS
 * before the request (or since), and how many emails the workspace has sent in that time.
 */
export async function supportDetail(viewer: Viewer, id: unknown) {
  guard(viewer);
  const r = await staffRequest(id);
  if (!r) return null;
  const since = new Date(r.createdAt.getTime() - REFUND_HOURS * 3_600_000);
  const plan = await summary(r.workspaceId);
  const live = Boolean(plan.subscriptionId) && LIVE.includes(plan.status);
  const [payments, [{ sent }], messages] = await Promise.all([
    live ? refundablePayments(r.workspaceId, since).catch(() => []) : [],
    db.select({ sent: count() }).from(campaignRecipients).where(and(eq(campaignRecipients.workspaceId, r.workspaceId), gte(campaignRecipients.sentAt, since))),
    thread(r.id),
  ]);
  return { ...r, messages, plan, live, payments, since, sent };
}

/** Posts a reply from support, and emails it to the person who asked. */
async function post(viewer: Viewer, r: NonNullable<Awaited<ReturnType<typeof staffRequest>>>, body: string, status: "answered" | "closed") {
  await db.insert(supportMessages).values({ requestId: r.id, userId: viewer.id, staff: true, body });
  await db.update(supportRequests).set({ status, updatedAt: new Date() }).where(eq(supportRequests.id, r.id));
  if (r.email) {
    await sendAccountMail({
      to: r.email, subject: "MailVayu support replied", text: body.slice(0, 1500), button: "Open your request", url: appUrl(`/support/${r.id}`),
      after: "Reply from Support in MailVayu if you need anything else.",
    }).catch(() => {});
  }
}

export async function replyAsStaff(viewer: Viewer, id: unknown, message: unknown, close: boolean): Promise<Result> {
  guard(viewer);
  const r = await staffRequest(id);
  if (!r) return { error: "No such request." };
  const body = text.safeParse(message);
  if (!body.success) return { error: body.error.issues[0].message };
  await post(viewer, r, body.data, close ? "closed" : "answered");
  await audit(viewer, close ? "reply and close support request" : "reply to support request", "workspace", r.workspaceId, SUPPORT_TOPICS[r.topic as Topic] ?? r.topic);
  return { done: close ? "Replied and closed. They get your reply by email." : "Replied. They get it by email too." };
}

/** Closes a request without a reply, or opens it again. */
export async function setRequestOpen(viewer: Viewer, id: unknown, open: boolean): Promise<Result> {
  guard(viewer);
  const r = await staffRequest(id);
  if (!r) return { error: "No such request." };
  await db.update(supportRequests).set({ status: open ? "open" : "closed", updatedAt: new Date() }).where(eq(supportRequests.id, r.id));
  return { done: open ? "Opened again." : "Closed." };
}

/**
 * Cancels the plan a request is about: with `refund`, at once, refunding the payments made within REFUND_HOURS
 * before the request; otherwise at the end of the time paid for. The customer is told in the request and by email.
 */
export async function cancelForRequest(viewer: Viewer, id: unknown, refund: boolean): Promise<Result> {
  guard(viewer);
  const r = await staffRequest(id);
  if (!r) return { error: "No such request." };
  const s = await summary(r.workspaceId);
  if (!s.subscriptionId || !LIVE.includes(s.status)) return { error: "This workspace has no plan or trial to cancel." };
  let message: string;
  if (refund) {
    const out = await cancelAndRefund(r.workspaceId, new Date(r.createdAt.getTime() - REFUND_HOURS * 3_600_000), `support-${r.id}`);
    if (out.failed.length) {
      await audit(viewer, "cancel plan, refund failed", "workspace", r.workspaceId, out.failed.join("; "));
      return { error: `The plan is cancelled, but a refund failed: ${out.failed.join("; ")}. Refund it from the Razorpay dashboard, then reply to them.` };
    }
    message = out.refunded
      ? `We’ve cancelled your plan and refunded ${inr(out.refunded)}. Razorpay sends it back to the card or UPI account you paid with, usually within 5 to 7 working days.`
      : "We’ve cancelled your plan. Nothing more will be charged.";
  } else {
    const c = await cancel(r.workspaceId);
    if (c.error) return c;
    message = `We’ve cancelled your plan. ${c.done}`;
  }
  await post(viewer, r, message, "closed");
  await audit(viewer, refund ? "cancel plan and refund" : "cancel plan", "workspace", r.workspaceId, message);
  return { done: message };
}
