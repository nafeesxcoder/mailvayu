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
    const url = new URL(req.url, "http://razorpay.test");
    if (req.method === "POST" && url.pathname === "/v1/subscriptions") {
      const sub = { id: `sub_${subs.size + 1}`, status: "created", plan_id: json.plan_id, notes: json.notes, current_end: null, start_at: json.start_at ?? null, created_at: Math.floor(Date.now() / 1000) };
      subs.set(sub.id, sub); return send(200, sub);
    }
    if (req.method === "GET" && url.pathname === "/v1/subscriptions") {
      // Every workspace's subscriptions, newest first.
      const from = Number(url.searchParams.get("from") ?? 0), count = Number(url.searchParams.get("count") ?? 10), skip = Number(url.searchParams.get("skip") ?? 0);
      const items = [...subs.values()].reverse().filter((s) => s.created_at >= from).sort((a, b) => b.created_at - a.created_at).slice(skip, skip + count);
      return send(200, { entity: "collection", count: items.length, items });
    }
    const m = url.pathname.match(/^\/v1\/subscriptions\/(sub_\w+?)(\/cancel)?$/);
    if (m && subs.has(m[1])) {
      // Cancelling at the end of the cycle leaves it running until then, as Razorpay does.
      if (m[2] && !json?.cancel_at_cycle_end) subs.get(m[1]).status = "cancelled";
      return send(200, subs.get(m[1]));
    }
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
/** Where a page sent the browser: a redirect header, or Next's redirect inside a page that had started streaming. */
const goesTo = (res) => new URL(res.location ?? res.text.match(/NEXT_REDIRECT;replace;([^;]+);/)?.[1] ?? "/", t.BASE);
const now = () => Math.floor(Date.now() / 1000);
/** A subscription Razorpay has for this workspace that MailVayu never heard about, as if paid on an earlier checkout. */
const paidEarlier = (id, ws, ago) => subs.set(id, { id, status: "authenticated", plan_id: "plan_starter", notes: { workspace_id: ws, plan: "starter", trial: "yes" }, current_end: null, start_at: now() + 7 * 86400 - ago, created_at: now() - ago }).get(id);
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
    assert.equal(started.description, "7-day trial for ₹1, then Starter at ₹299 a month", "the checkout says what the trial turns into");
    const sent = calls.find((c) => c.method === "POST" && c.url === "/v1/subscriptions").body;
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

    // Webhooks: a forged one is refused; a real one makes Pro active; a repeat changes nothing. Razorpay changes its
    // own record first, and MailVayu reads the subscription as it is now, whatever the event says.
    const entity = { id: "sub_1", plan_id: "plan_pro", status: "active", current_end: Math.floor(Date.now() / 1000) + 30 * 86400, notes: { workspace_id: u.ws, plan: "starter", trial: "yes" } };
    const forged = await fetch(`${t.BASE}/api/billing/webhook`, { method: "POST", body: JSON.stringify({ event: "subscription.charged", payload: { subscription: { entity } } }), headers: { "X-Razorpay-Signature": "nope" } });
    assert.equal(forged.status, 400);
    assert.equal((await workspace(u.ws)).billing_status, "trialing");
    // An email ID connected during the trial is capped at 50 a day; the paid plan gives it its normal amount.
    await q("insert into sending_accounts (workspace_id, from_name, email, provider, username, password_enc, smtp_host, smtp_port, smtp_security, daily_limit) values ($1, 'T', 'trial-id@acme.test', 'gmail', 'x', 'v1:x:x:x', 'localhost', 1036, 'none', 50)", [u.ws]);
    Object.assign(subs.get("sub_1"), entity);
    assert.equal((await hook("subscription.charged", entity, "evt_charge_1")).status, 200);
    w = await workspace(u.ws);
    assert.deepEqual([w.billing_status, w.plan], ["active", "pro"]);
    assert.deepEqual(await q("select daily_limit from sending_accounts where workspace_id = $1", [u.ws]), [{ daily_limit: 100 }], "the trial's 50 a day goes up with the paid plan");
    assert.deepEqual((await q("select name from heartbeats where name like 'razorpay%' order by name")).map((r) => r.name), ["razorpay_webhook", "razorpay_webhook_refused"], "the admin overview can tell whether webhooks arrive");
    assert.ok(w.current_period_end);
    await q("update workspaces set plan = 'starter' where id = $1", [u.ws]);
    await hook("subscription.charged", entity, "evt_charge_1");
    assert.equal((await workspace(u.ws)).plan, "starter", "the same event twice is handled once");
    await q("update workspaces set plan = 'pro' where id = $1", [u.ws]);

    calls.length = 0;
    assert.match((await B.changePlan(u.ws, "max")).done, /Switched to Max/);
    assert.deepEqual(calls.at(-1), { method: "PATCH", url: "/v1/subscriptions/sub_1", body: { plan_id: "plan_max", schedule_change_at: "now", customer_notify: 1 }, auth: calls.at(-1).auth });
    assert.equal((await workspace(u.ws)).plan, "max");

    Object.assign(subs.get("sub_1"), { plan_id: "plan_max", status: "halted" });
    await hook("subscription.halted", subs.get("sub_1"));
    assert.equal((await workspace(u.ws)).billing_status, "past_due");
    assert.equal(await B.canSend(u.ws), false, "sending stops when payment fails");
    assert.match(clean(await u.b.go("/dashboard")), /last payment didn’t go through/);
    subs.get("sub_1").status = "active";
    await hook("subscription.charged", subs.get("sub_1"));
    assert.equal((await workspace(u.ws)).billing_status, "active");
    // A late event can't undo what Razorpay has now.
    await hook("subscription.halted", { ...entity, status: "halted" });
    assert.equal((await workspace(u.ws)).billing_status, "active", "the subscription is active again in Razorpay");

    calls.length = 0;
    assert.match((await B.cancel(u.ws)).done, /stays active until the end of this month/);
    assert.deepEqual(calls.at(-1).body, { cancel_at_cycle_end: 1 });
    assert.equal((await workspace(u.ws)).cancel_at_period_end, true);
    assert.match((await B.cancel(u.ws)).error, /already cancelled/);
    // At the end of the month Razorpay ends it and says so.
    subs.get("sub_1").status = "cancelled";
    await q("update workspaces set current_period_end = now() - interval '1 minute' where id = $1", [u.ws]);
    await hook("subscription.cancelled", subs.get("sub_1"));
    assert.equal((await workspace(u.ws)).billing_status, "cancelled");
    assert.match((await B.startCheckout(u.ws, "pro", true)).error, /already used its trial/);
  });

  test("a paid plan whose confirmation and webhook were missed is switched on from Razorpay", async () => {
    const u = await freshUser();
    const started = await B.startCheckout(u.ws, "growth", false);
    assert.equal(await B.syncFromRazorpay(u.ws), false, "nothing to do while Razorpay hasn't been paid");
    Object.assign(subs.get(started.subscriptionId), { status: "active", current_end: Math.floor(Date.now() / 1000) + 30 * 86400 });
    const opened = goesTo(await u.b.go("/billing"));
    assert.deepEqual([opened.pathname, opened.searchParams.get("done")], ["/dashboard", "Payment received. Your plan is active."], "opening Billing asks Razorpay, switches the plan on and goes into the app");
    assert.match(clean(await u.b.go(opened.pathname + opened.search)), /Payment received\. Your plan is active\./);
    assert.match(clean(await u.b.go("/billing")), /Renews on/);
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

  test("a ₹1 trial paid after Razorpay's window closed is found, and the customer goes into the app", async () => {
    const u = await freshUser();
    calls.length = 0;
    const first = await B.startCheckout(u.ws, "pro", true);
    const again = await B.startCheckout(u.ws, "pro", true);
    assert.equal(again.subscriptionId, first.subscriptionId, "trying again reuses the unpaid checkout");
    assert.equal(calls.filter((c) => c.method === "POST" && c.url === "/v1/subscriptions").length, 1, "so there is only one subscription to pay");
    assert.equal(await B.syncFromRazorpay(u.ws), false, "nothing to do before the payment");

    // The customer approves ₹1 in their UPI app, and Razorpay's window never reports back.
    subs.get(first.subscriptionId).status = "authenticated";
    const opened = goesTo(await u.b.go("/billing"));
    assert.deepEqual([opened.pathname, opened.searchParams.get("done")], ["/dashboard", "Your 7-day trial has started."]);
    assert.match(clean(await u.b.go(opened.pathname + opened.search)), /Your 7-day trial has started\./);
    const w = await workspace(u.ws);
    assert.deepEqual([w.billing_status, w.plan, w.subscription_id], ["trialing", "trial", first.subscriptionId]);
    assert.equal(new Date(w.trial_ends_at).getTime(), subs.get(first.subscriptionId).start_at * 1000, "the trial ends when Razorpay first charges");
    assert.match(clean(await u.b.go("/billing")), /Trial until/);
    assert.equal(await B.canSend(u.ws), true);
    assert.match((await B.startCheckout(u.ws, "pro", true)).error, /already have a plan/);
  });

  test("a payment on an earlier checkout is switched on instead of charging again, and a second paid one is cancelled", async () => {
    const u = await freshUser();
    const trial = await B.startCheckout(u.ws, "pro", true);
    // The trial's payment didn't seem to go through, so the customer chose Starter instead: a new checkout.
    const starter = await B.startCheckout(u.ws, "starter", false);
    assert.notEqual(starter.subscriptionId, trial.subscriptionId, "a different plan needs its own subscription");
    assert.equal((await workspace(u.ws)).subscription_id, starter.subscriptionId);
    // Razorpay then confirms the trial, and an even earlier checkout turns out to be paid too.
    subs.get(trial.subscriptionId).status = "authenticated";
    paidEarlier("sub_earlier_1", u.ws, 600);
    calls.length = 0;
    const r = await B.startCheckout(u.ws, "starter", false);
    assert.deepEqual(r, { paid: true, done: "Your 7-day trial has started." }, "no second charge");
    const w = await workspace(u.ws);
    assert.deepEqual([w.billing_status, w.subscription_id], ["trialing", trial.subscriptionId], "the newest paid checkout is kept");
    assert.equal(subs.get("sub_earlier_1").status, "cancelled", "the other paid one won't charge again");
    assert.deepEqual(calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body]), [["/v1/subscriptions/sub_earlier_1/cancel", { cancel_at_cycle_end: 0 }]]);
  });

  test("webhooks about another subscription don't change the plan, and a second paid one is cancelled", async () => {
    const u = await freshUser();
    const s = await B.startCheckout(u.ws, "pro", true);
    await B.confirmCheckout(u.ws, { paymentId: "pay_w", subscriptionId: s.subscriptionId, signature: sign(RZP.RAZORPAY_KEY_SECRET, `pay_w|${s.subscriptionId}`) });
    const plan = async () => { const w = await workspace(u.ws); return [w.billing_status, w.subscription_id]; };
    assert.deepEqual(await plan(), ["trialing", s.subscriptionId]);
    // An old checkout that ends changes nothing.
    assert.equal((await hook("subscription.cancelled", { id: "sub_gone_1", status: "cancelled", plan_id: "plan_starter", notes: { workspace_id: u.ws, trial: "yes" } })).status, 200);
    assert.deepEqual(await plan(), ["trialing", s.subscriptionId]);
    // A second checkout that gets paid is cancelled at once.
    calls.length = 0;
    assert.equal((await hook("subscription.authenticated", paidEarlier("sub_twice_1", u.ws, 60))).status, 200);
    assert.deepEqual(calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body]), [["/v1/subscriptions/sub_twice_1/cancel", { cancel_at_cycle_end: 0 }]]);
    assert.deepEqual(await plan(), ["trialing", s.subscriptionId]);
    // A late event for the trial itself can't start it again once cancelled.
    await B.cancel(u.ws);
    await hook("subscription.authenticated", { ...subs.get(s.subscriptionId), status: "authenticated" });
    assert.equal((await workspace(u.ws)).billing_status, "cancelled");
  });

  test("promo codes: the discount for its days is paid at the start, then the normal price, and each workspace uses a code once", async () => {
    const A = await import("../src/admin.ts");
    const boss = await freshUser();
    const [{ id: bossId }] = await q("select id from users where email = $1", [boss.email]);
    const viewer = { id: bossId, email: boss.email, isPlatformAdmin: true };
    assert.match((await A.savePromoCode(viewer, "launch50", "50", "30")).done, /LAUNCH50 is ready: 50% off for 30 days/);
    assert.match((await A.savePromoCode(viewer, "x", "50", "30")).error, /3 to 30 letters/);
    assert.match((await A.savePromoCode(viewer, "FREE100", "101", "30")).error, /between 1% and 100%/);
    assert.match((await A.savePromoCode(viewer, "FREE100", "100", "30")).done, /is ready/);
    assert.match((await A.savePromoCode(viewer, "free100", "100", "60")).done, /FREE100 is changed: 100% off for 60 days/);
    assert.equal(B.promoPrice("starter", { percentOff: 50, days: 30 }), 150);
    assert.equal(B.promoPrice("max", { percentOff: 50, days: 90 }), 2999);
    assert.equal(B.promoPrice("starter", { percentOff: 100, days: 30 }), 1, "Razorpay needs ₹1 at least");

    const u = await freshUser();
    // The Billing page takes the code and shows what each plan costs with it.
    const page = clean(await u.b.go("/billing?code=launch50"));
    assert.match(page, /Code LAUNCH50: 50% off for 30 days/);
    assert.match(page, /<b>₹150<\/b> for the first 30 days with LAUNCH50, then ₹299 a month/);
    assert.match(clean(await u.b.go("/billing?code=NOPE")), /The code NOPE doesn’t exist or has ended/);

    calls.length = 0;
    const started = await B.startCheckout(u.ws, "starter", false, " launch50 ");
    assert.equal(started.amount, 15000);
    assert.equal(started.description, "Starter: 50% off for 30 days (₹150 now), then ₹299 a month");
    const sent = calls.find((c) => c.method === "POST" && c.url === "/v1/subscriptions").body;
    assert.equal(sent.plan_id, "plan_starter");
    assert.deepEqual(sent.addons, [{ item: { name: "LAUNCH50: 50% off for 30 days", amount: 15000, currency: "INR" } }], "₹150 now");
    assert.ok(Math.abs(sent.start_at - (now() + 30 * 86400)) < 120, "₹299 a month starts after the 30 days");
    assert.equal(sent.notes.promo, "LAUNCH50");

    // The customer pays ₹150: Starter works for the 30 days, then renews at ₹299.
    subs.get(started.subscriptionId).status = "authenticated";
    assert.equal(goesTo(await u.b.go("/billing")).searchParams.get("done"), "Payment received. Your plan is active.");
    let w = await workspace(u.ws);
    assert.deepEqual([w.billing_status, w.plan], ["active", "starter"]);
    assert.equal(new Date(w.current_period_end).getTime(), subs.get(started.subscriptionId).start_at * 1000);
    assert.match(clean(await u.b.go("/billing")), /Promo code LAUNCH50: 50% off, paid until/);
    assert.equal(await B.canSend(u.ws), true);
    assert.deepEqual(await q("select code, percent_off from promo_redemptions where workspace_id = $1", [u.ws]), [{ code: "LAUNCH50", percent_off: 50 }]);
    assert.equal((await A.listPromoCodes(viewer)).find((c) => c.code === "LAUNCH50").used, 1);

    // Cancelling during those days stops every later charge, and the plan works until they end.
    calls.length = 0;
    assert.match((await B.cancel(u.ws)).done, /Your plan works until .+, and you won’t be charged again/);
    assert.deepEqual(calls.at(-1).body, { cancel_at_cycle_end: 0 }, "before the first monthly charge Razorpay has no cycle to finish");
    w = await workspace(u.ws);
    assert.deepEqual([w.billing_status, w.cancel_at_period_end], ["active", true]);
    await hook("subscription.cancelled", subs.get(started.subscriptionId));
    assert.equal((await workspace(u.ws)).billing_status, "active", "Razorpay's notice doesn't end the days already paid for");
    assert.equal(await B.canSend(u.ws), true);
    await q("update workspaces set current_period_end = now() - interval '1 minute' where id = $1", [u.ws]);
    assert.equal(await B.canSend(u.ws), false, "once they end, the plan stops");
    assert.equal((await workspace(u.ws)).billing_status, "cancelled");

    // One workspace uses a code once, a code that's off doesn't work, and a used code can't be deleted.
    assert.match((await B.startCheckout(u.ws, "starter", false, "LAUNCH50")).error, /already used LAUNCH50/);
    assert.match((await A.setPromoActive(viewer, "FREE100", false)).done, /FREE100 is off/);
    assert.match((await B.startCheckout(u.ws, "growth", false, "free100")).error, /doesn’t exist or has ended/);
    assert.match((await A.deletePromoCode(viewer, "LAUNCH50")).error, /has been used/);
    assert.match((await A.deletePromoCode(viewer, "FREE100")).done, /FREE100 is deleted/);
  });

  test("one workspace's payment can't activate another", async () => {
    const a = await freshUser(), b = await freshUser();
    const s = await B.startCheckout(a.ws, "starter", false);
    assert.match((await B.confirmCheckout(b.ws, { paymentId: "pay_x", subscriptionId: s.subscriptionId, signature: sign(RZP.RAZORPAY_KEY_SECRET, `pay_x|${s.subscriptionId}`) })).error, /isn’t for this workspace/);
    assert.equal((await workspace(b.ws)).billing_status, "none");
  });
});
