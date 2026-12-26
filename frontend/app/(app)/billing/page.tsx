import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { paidMessage, promoPrice, promoQuote, summary, syncFromRazorpay } from "@mailvanta/backend/billing";
import { PAID_PLANS, PLANS, TRIAL_DAYS, TRIAL_PLAN, type PlanId } from "@mailvanta/backend/plans";
import { Checkout } from "@/components/billing/Checkout";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { Badge, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { cancelPlan, changePlan } from "@/lib/billing/actions";

export const metadata: Metadata = { title: "Plan & billing" };
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const day = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Kolkata" }).format(d) : "");

export default async function Billing({ searchParams }: PageProps<"/billing">) {
  const user = await requireUser();
  // A payment whose confirmation or webhook was missed, even one made on an earlier checkout, switches the plan on
  // here, and then the customer goes straight into the app.
  const before = await summary(user.workspace.id);
  const synced = await syncFromRazorpay(user.workspace.id, { deep: true }).catch(() => false);
  const [s, { done, problem, code }] = await Promise.all([synced ? summary(user.workspace.id) : before, searchParams]);
  const started = synced && s.status !== before.status && paidMessage(s.status);
  if (started) redirect(`/dashboard?done=${encodeURIComponent(started)}`);
  const canManage = user.role !== "member";
  const current = PLANS[s.plan as PlanId];
  const live = s.status === "active" || s.status === "trialing";
  // A promo code works when choosing a plan: without one, or after a plan ended or its payment failed.
  const canBuy = canManage && s.configured && (s.status === "none" || s.status === "cancelled" || s.status === "past_due");
  const typed = typeof code === "string" ? code.trim().slice(0, 30) : "";
  const quote = canBuy && typed ? await promoQuote(user.workspace.id, typed) : null;
  const offer = quote && !("error" in quote) ? quote : null;

  const status = {
    none: { badge: "Needs attention", text: `Start your ${TRIAL_DAYS}-day trial for ₹1 to connect email IDs and send campaigns.` },
    trialing: { badge: "Trial", text: `Trial until ${day(s.trialEndsAt)}. Then ${PLANS[TRIAL_PLAN].name} renews at ${inr(PLANS[TRIAL_PLAN].monthly)} a month. Razorpay reminds you before each charge.` },
    active: {
      badge: "Active",
      text: s.cancelAtPeriodEnd ? `Cancelled. Your plan works until ${day(s.currentPeriodEnd)} and won’t renew.`
        : s.promo ? `Promo code ${s.promo.code}: ${s.promo.percentOff}% off, paid until ${day(s.promo.endsAt)}. Then it renews at ${inr(current.monthly)} a month.`
        : `Renews on ${day(s.currentPeriodEnd)} at ${inr(current.monthly)}.`,
    },
    past_due: { badge: "Payment failed", text: "The last payment didn’t go through, so sending is stopped. Razorpay retries automatically; update your payment method from the link in their email." },
    cancelled: { badge: "Paused", text: "Your subscription has ended. Choose a plan to send again." },
    manual: { badge: "Free", text: `Your ${current.name} plan is free, given by MailVayu. You won’t be charged.` },
  }[s.status];

  return (
    <div className="billing-page">
      <PageHead title="Plan & billing" text="Check your plan, start the ₹1 trial or a monthly plan, and use a promo code." />
      <Done text={done} />
      {typeof problem === "string" && problem.length < 300 && <p className="notice bad" role="alert">{problem}</p>}
      {!s.configured && <p className="notice">Online payments aren’t switched on yet. MailVayu support can set up your plan.</p>}
      <section className="panel plan-now">
        <div className="between"><h2>{s.status === "none" ? "No plan yet" : `${current.name} plan`}</h2><Badge>{status.badge}</Badge></div>
        <p>{status.text}</p>
        {canManage && s.configured && live && !s.cancelAtPeriodEnd && (
          <form action={cancelPlan}><ConfirmButton message={s.status === "trialing" ? "Cancel the trial? You won’t be charged and sending stops." : `Cancel your plan? It works until ${s.currentPeriodEnd ? day(s.currentPeriodEnd) : "the end of this month"}, then stops.`}>{s.status === "trialing" ? "Cancel trial" : "Cancel plan"}</ConfirmButton></form>
        )}
      </section>

      {canManage && s.status === "none" && !s.trialUsed && (
        <section className="panel trial-card">
          <h2>Try MailVayu for {TRIAL_DAYS} days for ₹1</h2>
          <p>Connect {PLANS.trial.maxAccounts} email IDs and send up to {PLANS.trial.maxDailyPerAccount} emails a day from each. Pay ₹1 now and set up auto-pay with your card or UPI. After {TRIAL_DAYS} days {PLANS[TRIAL_PLAN].name} starts at {inr(PLANS[TRIAL_PLAN].monthly)} a month, unless you cancel before then.</p>
          <Checkout plan={TRIAL_PLAN} trial label="Start trial for ₹1" enabled={s.configured} />
        </section>
      )}

      <h2 className="section-title">Monthly plans</h2>
      {canBuy && (
        <form className="inline-form promo-form" action="/billing">
          <label>Promo code<input name="code" defaultValue={offer?.code ?? typed} maxLength={30} autoComplete="off" /></label>
          <button className="btn outline small">Apply</button>
        </form>
      )}
      {quote && ("error" in quote ? <p className="notice bad" role="alert">{quote.error}</p>
        : <p className="notice ok" role="status">Code {quote.code}: {quote.percentOff}% off for {quote.days} {quote.days === 1 ? "day" : "days"}. Choose a plan below.</p>)}
      <div className="plans compact-plans">
        {PAID_PLANS.map((p) => {
          const mine = live && s.plan === p.id;
          return (
            <section key={p.id} className={mine ? "plan featured" : "plan"}>
              <h3>{p.name}</h3>
              <p className="price"><b>{inr(p.monthly)}</b> per month</p>
              {offer && !mine && <p className="fine"><b>{inr(promoPrice(p.id, offer))}</b> for the first {offer.days} {offer.days === 1 ? "day" : "days"} with {offer.code}, then {inr(p.monthly)} a month.</p>}
              <ul>{[`${p.maxAccounts.toLocaleString("en-IN")} email IDs`, "Unlimited contacts and emails", "Inbox for all email IDs"].map((i) => <li key={i}><Icon name="check" size={18} />{i}</li>)}</ul>
              {!canManage ? null : mine ? <p className="fine">Your plan</p>
                : s.status === "active" ? (s.configured && !s.promo ? <form action={changePlan}><input type="hidden" name="plan" value={p.id} /><button className="btn outline">Switch to {p.name}</button></form> : null)
                : s.status !== "manual" && s.status !== "trialing" ? <Checkout plan={p.id} trial={false} promo={offer?.code} label={`Choose ${p.name}`} className={offer ? "btn" : "btn outline"} enabled={s.configured} /> : null}
            </section>
          );
        })}
      </div>
      {!canManage && <p className="fine">Only the workspace owner or an admin can change the plan.</p>}
      <p className="fine">Payments are handled by Razorpay. MailVayu never sees your card or UPI details. Receipts come from Razorpay by email.</p>
    </div>
  );
}
