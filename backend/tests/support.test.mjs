// End-to-end tests for Support: requests and replies (with an email each way), and cancelling a plan through support,
// with a refund when it's asked for within 24 hours of a payment. A small fake Razorpay stands in, so nothing is charged.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, describe, test } from "node:test";
import { stack } from "./helpers.mjs";

const RZP_PORT = 3203;
const NOTIFY = "support-inbox@mailvayu.test";
const RZP = {
  RAZORPAY_KEY_ID: "rzp_test_key", RAZORPAY_KEY_SECRET: "test_secret_123", RAZORPAY_WEBHOOK_SECRET: "webhook_secret_456",
  RAZORPAY_PLAN_STARTER: "plan_starter", RAZORPAY_PLAN_GROWTH: "plan_growth", RAZORPAY_PLAN_PRO: "plan_pro", RAZORPAY_PLAN_MAX: "plan_max",
  RAZORPAY_API_BASE: `http://127.0.0.1:${RZP_PORT}/v1`,
};
const t = stack({ name: "mailvanta_test_support", port: 3133, smtpPort: 1063, webPort: 8063, env: { ...RZP, SITE_NOTIFY_EMAIL: NOTIFY } });
const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const clean = (res) => res.text.replace(/<!-- -->/g, "");
const said = (res) => new URL(res.location ?? "/", t.BASE).searchParams.get("done") ?? "";
const now = () => Math.floor(Date.now() / 1000);

const subs = new Map(), payments = new Map(), invoices = [], calls = [];
let api, S, B;
before(async () => {
  Object.assign(process.env, { DATABASE_URL: t.env.DATABASE_URL, APP_URL: t.BASE, SITE_NOTIFY_EMAIL: NOTIFY }, RZP);
  // The fake Razorpay: subscriptions, their invoices, payments and refunds.
  api = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const json = body ? JSON.parse(body) : null;
    const url = new URL(req.url, "http://razorpay.test");
    calls.push({ method: req.method, path: url.pathname, body: json, key: req.headers["x-refund-idempotency"] });
    const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    let m;
    if ((m = url.pathname.match(/^\/v1\/subscriptions\/(sub_\w+?)(\/cancel)?$/)) && subs.has(m[1])) {
      if (m[2] && !json?.cancel_at_cycle_end) subs.get(m[1]).status = "cancelled";
      return send(200, subs.get(m[1]));
    }
    if (url.pathname === "/v1/invoices") return send(200, { entity: "collection", items: invoices.filter((i) => i.subscription_id === url.searchParams.get("subscription_id")) });
    if ((m = url.pathname.match(/^\/v1\/payments\/(pay_\w+?)(\/refund)?$/)) && payments.has(m[1])) {
      const p = payments.get(m[1]);
      if (!m[2]) return send(200, p);
      p.amount_refunded += json.amount;
      if (p.amount_refunded >= p.amount) p.status = "refunded";
      return send(200, { id: `rfnd_${m[1]}`, entity: "refund", amount: json.amount, payment_id: p.id, status: "processed" });
    }
    send(404, { error: { description: "Not found" } });
  });
  await new Promise((r) => api.listen(RZP_PORT, "127.0.0.1", r));
  S = await import("../src/support.ts");
  B = await import("../src/billing/index.ts");
});
after(async () => { api?.close(); await globalThis.mailvantaPool?.end(); });

async function person(admin = false) {
  const u = await t.loggedIn();
  const [{ workspace_id: ws, id }] = await q("select m.workspace_id, u.id from members m join users u on u.id = m.user_id where u.email = $1", [u.email]);
  if (admin) await q("update users set is_platform_admin = true where id = $1", [id]);
  return { ...u, ws, id };
}
/** A workspace on Starter whose last payment (₹299) was `hoursAgo` hours ago, on its invoice unless `invoice` is false. */
function paying(ws, sub, hoursAgo, { invoice = true } = {}) {
  subs.set(sub, { id: sub, status: "active", plan_id: "plan_starter", notes: { workspace_id: ws, plan: "starter", trial: "no" }, current_end: now() + 29 * 86400 });
  const pay = `pay_${sub.slice(4)}`;
  payments.set(pay, { id: pay, amount: 29900, amount_refunded: 0, status: "captured", created_at: now() - hoursAgo * 3600 });
  if (invoice) invoices.push({ id: `inv_${sub}`, subscription_id: sub, payment_id: pay, status: "paid", paid_at: now() - hoursAgo * 3600 });
  return q("update workspaces set plan = 'starter', billing_status = 'active', subscription_id = $2, current_period_end = now() + interval '29 days', cancel_at_period_end = false where id = $1", [ws, sub]);
}

describe("support", { concurrency: 1 }, () => {
  test("a request reaches support by email, support replies, and the customer sees it and is emailed", async () => {
    const c = await person(), staff = await person(true);
    const sent = await c.b.submit("/support", { topic: "email_ids", message: "My Gmail ID shows an error when I connect it." });
    const id = sent.location?.match(/^\/support\/([0-9a-f-]{36})\?done=/)?.[1];
    assert.ok(id, `opens the request: ${sent.location}`);
    assert.equal(said(sent), "Sent. We’ll reply within one working day.");
    const told = await t.waitMail(NOTIFY, /^Support: Email IDs from /);
    assert.match(told.text, /My Gmail ID shows an error/);
    assert.match(clean(await c.b.go("/support")), /Email IDs[\s\S]*Waiting for reply/);

    assert.match(clean(await staff.b.go("/admin/support")), new RegExp(`/admin/support/${id}`));
    assert.match(clean(await staff.b.go(`/admin/support/${id}`)), /My Gmail ID shows an error/);
    assert.match(said(await staff.b.submit(`/admin/support/${id}`, { message: "Turn on 2-Step Verification, then create an App Password." }, { pick: 'name="message"' })), /Replied/);
    const reply = await t.waitMail(c.email, "MailVayu support replied");
    assert.match(reply.text, /Turn on 2-Step Verification/);
    assert.match(clean(await c.b.go(`/support/${id}`)), /MailVayu support[\s\S]*Turn on 2-Step Verification[\s\S]*Replied/);

    // The customer answers, and the request waits for support again.
    assert.equal(said(await c.b.submit(`/support/${id}`, { message: "Thanks, that worked." })), "Sent. We’ll reply within one working day.");
    assert.deepEqual(await q("select status from support_requests where id = $1", [id]), [{ status: "open" }]);
    await t.waitMail(NOTIFY, /replied$/);

    // Nobody else can open it, and only the owner or an admin can ask to cancel.
    const other = await person();
    // The page streams, so a request from another workspace is the not-found page rather than a 404 status.
    const theirs = clean(await other.b.go(`/support/${id}`));
    assert.match(theirs, /This page doesn’t exist|NEXT_HTTP_ERROR_FALLBACK;404/);
    assert.doesNotMatch(theirs, /My Gmail ID shows an error/);
    assert.doesNotMatch(clean(await other.b.go("/support")), /My Gmail ID/);
    assert.match((await S.openRequest({ userId: c.id, email: c.email, name: "M", workspaceId: c.ws, role: "member" }, { topic: "cancel" })).error, /Only the workspace owner or an admin/);
    assert.match((await S.openRequest({ userId: c.id, email: c.email, name: "C", workspaceId: c.ws, role: "owner" }, { topic: "cancel" })).error, /no plan or trial to cancel/);
  });

  test("cancelling within 24 hours of a payment refunds it", async () => {
    const c = await person(), staff = await person(true);
    await paying(c.ws, "sub_soon1", 2);
    const billing = clean(await c.b.go("/billing"));
    assert.doesNotMatch(billing, />Cancel plan</, "cancelling is asked for in Support");
    assert.match(billing, /href="\/support\?topic=cancel"/);
    const asked = await c.b.submit("/support", { topic: "cancel", message: "" });
    const id = asked.location?.match(/^\/support\/([0-9a-f-]{36})/)?.[1];
    assert.equal(said(asked), "We’ve got your request to cancel. We’ll reply within one working day.");
    const again = await c.b.submit("/support", { topic: "cancel", message: "" });
    assert.equal(again.location?.match(/^\/support\/([0-9a-f-]{36})/)?.[1], id, "asking again goes to the same request");

    const page = clean(await staff.b.go(`/admin/support/${id}`));
    assert.match(page, /₹299 paid/);
    assert.match(page, />Cancel plan and refund ₹299</);
    calls.length = 0;
    const done = said(await staff.b.submit(`/admin/support/${id}`, {}, { pick: 'name="refund" value="true"' }));
    assert.match(done, /cancelled your plan and refunded ₹299/);
    assert.deepEqual(calls.filter((x) => x.method === "POST").map((x) => [x.path, x.body]), [
      ["/v1/subscriptions/sub_soon1/cancel", { cancel_at_cycle_end: 0 }],
      ["/v1/payments/pay_soon1/refund", { amount: 29900, speed: "normal", notes: { workspace_id: c.ws, reason: `support-${id}` } }],
    ]);
    assert.ok(calls.find((x) => x.path.endsWith("/refund")).key.includes("pay_soon1"), "a refund can't be sent twice");
    assert.deepEqual(await q("select billing_status from workspaces where id = $1", [c.ws]), [{ billing_status: "cancelled" }]);
    assert.deepEqual(await q("select status from support_requests where id = $1", [id]), [{ status: "closed" }]);
    assert.equal((await q("select count(*)::int n from billing_events where workspace_id = $1 and type = 'refund'", [c.ws]))[0].n, 1);
    assert.match((await t.waitMail(c.email, "MailVayu support replied")).text, /refunded ₹299[\s\S]*5 to 7 working days/);
    assert.match(clean(await c.b.go(`/support/${id}`)), /refunded ₹299/);
    assert.match(clean(await staff.b.go(`/admin/support/${id}`)), /This workspace has no plan or trial to cancel/, "nothing can be cancelled or refunded twice");
  });

  test("after 24 hours there is no refund: the plan stops at the end of the time paid for", async () => {
    const c = await person(), staff = await person(true);
    await paying(c.ws, "sub_late1", 30);
    const id = (await c.b.submit("/support", { topic: "cancel", message: "Too expensive for now." })).location.match(/^\/support\/([0-9a-f-]{36})/)[1];
    const page = clean(await staff.b.go(`/admin/support/${id}`));
    assert.match(page, /Nothing paid in the 24 hours before this request/);
    assert.doesNotMatch(page, /Cancel plan and refund/);
    calls.length = 0;
    assert.match(said(await staff.b.submit(`/admin/support/${id}`, {}, { pick: 'name="refund" value="false"' })), /stays active until the end of this month/);
    assert.deepEqual(calls.filter((x) => x.method === "POST").map((x) => x.body), [{ cancel_at_cycle_end: 1 }], "no refund");
    assert.deepEqual(await q("select billing_status, cancel_at_period_end from workspaces where id = $1", [c.ws]), [{ billing_status: "active", cancel_at_period_end: true }]);
  });

  test("a payment seen at checkout or in a webhook is found for a refund, even without an invoice", async () => {
    const c = await person();
    await paying(c.ws, "sub_noinv1", 1, { invoice: false });
    const since = new Date(Date.now() - 24 * 3600_000);
    assert.deepEqual(await B.refundablePayments(c.ws, since), [], "nothing MailVayu knows about");
    await q("insert into billing_events (id, type, workspace_id) values ('pay_noinv1', 'payment', $1)", [c.ws]);
    assert.deepEqual((await B.refundablePayments(c.ws, since)).map((p) => [p.id, p.rupees]), [["pay_noinv1", 299]]);
  });
});
