// End-to-end tests for billing. A small fake Razorpay API stands in for the real one, so nothing is charged.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { after, before, describe, test } from "node:test";
import { stack } from "./helpers.mjs";

const RZP_PORT = 3195;
const RZP = {
  RAZORPAY_KEY_ID: "rzp_test_key", RAZORPAY_KEY_SECRET: "test_secret_123", RAZORPAY_WEBHOOK_SECRET: "webhook_secret_456",
  RAZORPAY_PLAN_STARTER: "plan_starter", RAZORPAY_PLAN_GROWTH: "plan_growth", RAZORPAY_PLAN_PRO: "plan_pro", RAZORPAY_PLAN_MAX: "plan_max",
  RAZORPAY_API_BASE: `http://127.0.0.1:${RZP_PORT}/v1`,
};
const t = stack({ name: "mailvanta_test_billing", port: 3105, smtpPort: 1032, webPort: 8032, env: RZP });
let B, C, api;
const calls = [];
const subs = new Map();

before(async () => {
  Object.assign(process.env, { DATABASE_URL: t.env.DATABASE_URL, APP_URL: t.BASE }, RZP);
  // The fake Razorpay: it records each request and answers like the real subscriptions API.
  api = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const json = body ? JSON.parse(body) : null;
    calls.push({ method: req.method, url: req.url, body: json, auth: req.headers.authorization });
    const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    if (req.headers.authorization !== `Basic ${Buffer.from("rzp_test_key:test_secret_123").toString("base64")}`) return send(401, { error: { description: "Authentication failed" } });
    if (req.method === "POST" && req.url === "/v1/subscriptions") {
      const sub = { id: `sub_${subs.size + 1}`, status: "created", plan_id: json.plan_id, notes: json.notes, current_end: null };
      subs.set(sub.id, sub); return send(200, sub);
    }
    const m = req.url.match(/^\/v1\/subscriptions\/(sub_\d+)(\/cancel)?$/);
    if (m && subs.has(m[1])) return send(200, { ...subs.get(m[1]), ...(m[2] ? { status: "cancelled" } : {}) });
    send(404, { error: { description: "Not found" } });
  });
  await new Promise((r) => api.listen(RZP_PORT, "127.0.0.1", r));
  B = await import("../src/billing/index.ts");
  C = await import("../src/campaigns/index.ts");
});
after(async () => { api?.close(); await globalThis.mailvantaPool?.end(); });

const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const clean = (res) => res.text.replace(/<!-- -->/g, "");
const sign = (secret, value) => createHmac("sha256", secret).update(value).digest("hex");
const workspace = async (ws) => (await q("select plan, billing_status, trial_ends_at, current_period_end, cancel_at_period_end, subscription_id from workspaces where id = $1", [ws]))[0];
async function freshUser() {
  const u = await t.loggedIn();
  const [{ workspace_id: ws }] = await q("select workspace_id from members m join users u on u.id = m.user_id where u.email = $1", [u.email]);
  await q("update workspaces set billing_status = 'none', trial_ends_at = null where id = $1", [ws]);
  return { ...u, ws };
}
function hook(event, entity, id = `evt_${Math.random().toString(36).slice(2)}`) {
  const body = JSON.stringify({ event, payload: { subscription: { entity } } });
  return fetch(`${t.BASE}/api/billing/webhook`, { method: "POST", body, headers: { "Content-Type": "application/json", "X-Razorpay-Signature": sign(RZP.RAZORPAY_WEBHOOK_SECRET, body), "X-Razorpay-Event-Id": id } });
}

describe("billing", { concurrency: 1 }, () => {
  test("without a plan, email IDs and sending are locked", async () => {
    const u = await freshUser();
    const page = clean(await u.b.go("/billing"));
    assert.match(page, /Start trial for ₹1/);
    assert.match(clean(await u.b.go("/dashboard")), /Start your 7-day trial for ₹1/);
    const res = await u.b.submit("/accounts/new", { provider: "custom", inUse: "yes", email: "a@acme.test", fromName: "A", password: "pw", dailyLimit: "10", smtpHost: "localhost", smtpPort: "1032", smtpSecurity: "none", imapHost: "", imapPort: "", imapSecurity: "ssl" });
    assert.match(clean(res), /Start your ₹1 trial or choose a plan/);
    const draft = await C.saveDraft(u.ws, null, { name: "x", subject: "x", body: "x" });
    assert.match((await C.launchProblems(u.ws, draft.id)).join(" "), /Start your ₹1 trial/);
  });

  test("₹1 trial, then Starter: checkout, webhooks, plan change and cancel", async () => {
    const u = await freshUser();
    calls.length = 0;
    const started = await B.startCheckout(u.ws, "pro", true);
    assert.equal(started.subscriptionId, "sub_1");
    assert.equal(started.amount, 100);
    const sent = calls.find((c) => c.url === "/v1/subscriptions").body;
    assert.equal(sent.plan_id, "plan_starter", "a trial always turns into Starter");
    assert.deepEqual(sent.addons, [{ item: { name: "7-day trial", amount: 100, currency: "INR" } }], "₹1 now");
    assert.ok(Math.abs(sent.start_at - (Date.now() / 1000 + 7 * 86400)) < 120, "Starter starts charging in 7 days");
    assert.equal(sent.notes.workspace_id, u.ws);

    assert.match((await B.confirmCheckout(u.ws, { paymentId: "pay_1", subscriptionId: "sub_1", signature: "forged" })).error, /couldn’t verify/);
    assert.match((await B.confirmCheckout(u.ws, { paymentId: "pay_1", subscriptionId: "sub_999", signature: "x" })).error, /isn’t for this workspace/);
    const ok = await B.confirmCheckout(u.ws, { paymentId: "pay_1", subscriptionId: "sub_1", signature: sign(RZP.RAZORPAY_KEY_SECRET, "pay_1|sub_1") });
    assert.equal(ok.done, "Your 7-day trial has started.");
    let w = await workspace(u.ws);
    assert.equal(w.billing_status, "trialing");
    assert.equal(w.plan, "trial");
    assert.ok(Math.abs(new Date(w.trial_ends_at).getTime() - (Date.now() + 7 * 86400_000)) < 120_000);
    assert.match(clean(await u.b.go("/billing")), /Trial until/);
    assert.equal(await B.canSend(u.ws), true);
    assert.match((await B.startCheckout(u.ws, "pro", true)).error, /already have a plan/);

    // Webhooks: a forged one is refused; a real one makes Pro active; a repeat changes nothing.
    const entity = { id: "sub_1", plan_id: "plan_pro", status: "active", current_end: Math.floor(Date.now() / 1000) + 30 * 86400, notes: { workspace_id: u.ws, trial: "yes" } };
    const forged = await fetch(`${t.BASE}/api/billing/webhook`, { method: "POST", body: JSON.stringify({ event: "subscription.charged", payload: { subscription: { entity } } }), headers: { "X-Razorpay-Signature": "nope" } });
    assert.equal(forged.status, 400);
    assert.equal((await workspace(u.ws)).billing_status, "trialing");
    assert.equal((await hook("subscription.charged", entity, "evt_charge_1")).status, 200);
    w = await workspace(u.ws);
    assert.deepEqual([w.billing_status, w.plan], ["active", "pro"]);
    assert.ok(w.current_period_end);
    await q("update workspaces set plan = 'starter' where id = $1", [u.ws]);
    await hook("subscription.charged", entity, "evt_charge_1");
    assert.equal((await workspace(u.ws)).plan, "starter", "the same event twice is handled once");
    await q("update workspaces set plan = 'pro' where id = $1", [u.ws]);

    calls.length = 0;
    assert.match((await B.changePlan(u.ws, "max")).done, /Switched to Max/);
    assert.deepEqual(calls.at(-1), { method: "PATCH", url: "/v1/subscriptions/sub_1", body: { plan_id: "plan_max", schedule_change_at: "now", customer_notify: 1 }, auth: calls.at(-1).auth });
    assert.equal((await workspace(u.ws)).plan, "max");

    await hook("subscription.halted", { ...entity, plan_id: "plan_max", status: "halted" });
    assert.equal((await workspace(u.ws)).billing_status, "past_due");
    assert.equal(await B.canSend(u.ws), false, "sending stops when payment fails");
    assert.match(clean(await u.b.go("/dashboard")), /last payment didn’t go through/);
    await hook("subscription.charged", { ...entity, plan_id: "plan_max" });
    assert.equal((await workspace(u.ws)).billing_status, "active");

    calls.length = 0;
    assert.match((await B.cancel(u.ws)).done, /stays active until the end of this month/);
    assert.deepEqual(calls.at(-1).body, { cancel_at_cycle_end: 1 });
    assert.equal((await workspace(u.ws)).cancel_at_period_end, true);
    await hook("subscription.cancelled", { ...entity, status: "cancelled" });
    assert.equal((await workspace(u.ws)).billing_status, "cancelled");
    assert.match((await B.startCheckout(u.ws, "pro", true)).error, /already used its trial/);
  });

  test("a paid plan whose confirmation and webhook were missed is switched on from Razorpay", async () => {
    const u = await freshUser();
    const started = await B.startCheckout(u.ws, "growth", false);
    assert.equal(await B.syncFromRazorpay(u.ws), false, "nothing to do while Razorpay hasn't been paid");
    Object.assign(subs.get(started.subscriptionId), { status: "active", current_end: Math.floor(Date.now() / 1000) + 30 * 86400 });
    assert.match(clean(await u.b.go("/billing")), /Renews on/, "opening Billing asks Razorpay and switches the plan on");
    const w = await workspace(u.ws);
    assert.deepEqual([w.billing_status, w.plan], ["active", "growth"]);
    assert.equal(await B.syncFromRazorpay(u.ws), false, "an active plan isn't asked about again");
    // A subscription Razorpay has cancelled is switched off too.
    await q("update workspaces set pending_plan = 'growth' where id = $1", [u.ws]);
    subs.get(started.subscriptionId).status = "cancelled";
    assert.equal(await B.syncFromRazorpay(u.ws), true);
    assert.equal((await workspace(u.ws)).billing_status, "cancelled");
  });

  test("a plan Razorpay no longer knows (say, bought in test mode) can still be cancelled", async () => {
    const u = await freshUser();
    await q("update workspaces set billing_status = 'active', plan = 'starter', subscription_id = 'sub_999' where id = $1", [u.ws]);
    assert.match((await B.cancel(u.ws)).done, /isn’t in Razorpay any more/);
    const w = await workspace(u.ws);
    assert.deepEqual([w.billing_status, w.subscription_id], ["cancelled", null]);
    assert.equal((await B.subscriptionStatus("sub_999")), "missing");
  });

  test("cancelling during the trial ends it at once", async () => {
    const u = await freshUser();
    const s = await B.startCheckout(u.ws, "pro", true);
    await B.confirmCheckout(u.ws, { paymentId: "pay_9", subscriptionId: s.subscriptionId, signature: sign(RZP.RAZORPAY_KEY_SECRET, `pay_9|${s.subscriptionId}`) });
    calls.length = 0;
    assert.match((await B.cancel(u.ws)).done, /won’t be charged/);
    assert.deepEqual(calls.at(-1).body, { cancel_at_cycle_end: 0 });
    assert.equal((await workspace(u.ws)).billing_status, "cancelled");
  });

  test("one workspace's payment can't activate another", async () => {
    const a = await freshUser(), b = await freshUser();
    const s = await B.startCheckout(a.ws, "starter", false);
    assert.match((await B.confirmCheckout(b.ws, { paymentId: "pay_x", subscriptionId: s.subscriptionId, signature: sign(RZP.RAZORPAY_KEY_SECRET, `pay_x|${s.subscriptionId}`) })).error, /isn’t for this workspace/);
    assert.equal((await workspace(b.ws)).billing_status, "none");
  });
});
