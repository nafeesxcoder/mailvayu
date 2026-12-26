import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import Link from "next/link";
import { company } from "@mailvanta/backend/site";
import { connection } from "next/server";
import { REFUND_HOURS } from "@mailvanta/backend/billing";
import { PLANS, TRIAL_DAYS, TRIAL_PLAN } from "@mailvanta/backend/plans";
import { PageHero } from "../PageHero";

export const metadata: Metadata = pageMeta("/refund", "Refund and cancellation policy", "How cancelling and refunds work for MailVayu plans and the ₹1 trial.");

export default async function Refund() {
  await connection();
  const c = company();
  const contact = c.email ? <a className="link" href={`mailto:${c.email}`}>{c.email}</a> : <Link className="link" href="/contact">our contact page</Link>;
  return (
    <>
      <PageHero art="refund" label="Legal" title={<>Refund and <span>cancellation policy</span></>}>
        Last updated {c.updated}
      </PageHero>
      <section className="wrap doc">

        <h2>Cancelling</h2>
        <ul>
          <li>Ask from Support in the app and choose <b>Cancel my plan</b>. We reply within one working day.</li>
          <li><b>During the {TRIAL_DAYS}-day trial:</b> the trial ends and the {PLANS[TRIAL_PLAN].name} plan is never charged.</li>
          <li><b>On a paid plan:</b> it stays active until the end of the month (or year) you paid for, then stops. You won’t be charged again.</li>
        </ul>

        <h2>Refunds</h2>
        <ul>
          <li><b>Cancel within {REFUND_HOURS} hours of a payment and we refund that payment in full.</b> This includes the first payment for a plan, a renewal and the ₹1 trial.</li>
          <li>If you were charged twice, or charged after cancelling, we refund the extra amount in full.</li>
          <li>After {REFUND_HOURS} hours, payments aren’t refunded for a part-used month. Your plan keeps working until the end of the time you paid for.</li>
          <li>If we close your account for breaking our <Link className="link" href="/terms">terms</Link>, no refund is due.</li>
        </ul>

        <h2>How refunds are paid</h2>
        <p>Approved refunds go back to the original card or UPI account through Razorpay within 5 to 7 working days. Your bank may take a few more days to show it.</p>

        <h2>Delivery of the service</h2>
        <p>MailVayu is an online service. There is nothing to ship: your plan is active as soon as the payment succeeds, and the {PLANS.trial.name.toLowerCase()} starts as soon as the ₹1 payment is confirmed.</p>

        <h2>Ask for a refund</h2>
        <p>Ask from Support in the app, or write to {contact} with your account email and the payment date. We reply within one working day.</p>
      </section>
    </>
  );
}
