import type { Metadata } from "next";
import Link from "next/link";
import { company } from "@mailvanta/backend/site";
import { connection } from "next/server";
import { PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import "../pages.css";

export const metadata: Metadata = { title: "Refund and cancellation policy", description: "How cancelling and refunds work for MailVanta plans and the ₹1 trial." };

export default async function Refund() {
  await connection();
  const c = company();
  const contact = c.email ? <a className="link" href={`mailto:${c.email}`}>{c.email}</a> : <Link className="link" href="/contact">our contact page</Link>;
  return (
    <>
      <section className="wrap page-hero"><p className="kicker">Legal</p><h1>Refund and cancellation policy</h1></section>
      <section className="wrap doc">
        <p className="fine">Last updated {c.updated}</p>

        <h2>Cancelling</h2>
        <ul>
          <li>Cancel any time from Billing in the app. No phone call or email is needed.</li>
          <li><b>During the {TRIAL_DAYS}-day trial:</b> the trial ends at once and the Pro plan is never charged.</li>
          <li><b>On a paid plan:</b> it stays active until the end of the month (or year) you paid for, then stops. You won’t be charged again.</li>
        </ul>

        <h2>Refunds</h2>
        <ul>
          <li>The ₹1 trial payment is not refunded.</li>
          <li>If you were charged for a renewal you didn’t want, tell us within 7 days of the charge and haven’t sent any campaign since it; we will refund it in full.</li>
          <li>If you were charged twice, or charged after cancelling, we refund the extra amount in full.</li>
          <li>Otherwise, monthly charges aren’t refunded for a part-used month. For yearly plans cancelled within 14 days of payment, we refund the unused months.</li>
          <li>If we close your account for breaking our <Link className="link" href="/terms">terms</Link>, no refund is due.</li>
        </ul>

        <h2>How refunds are paid</h2>
        <p>Approved refunds go back to the original card or UPI account through Razorpay within 5 to 7 working days. Your bank may take a few more days to show it.</p>

        <h2>Delivery of the service</h2>
        <p>MailVanta is an online service. There is nothing to ship: your plan is active as soon as the payment succeeds, and the {PLANS.trial.name.toLowerCase()} starts as soon as the ₹1 payment is confirmed.</p>

        <h2>Ask for a refund</h2>
        <p>Write to {contact} with your account email and the payment date. We reply within 2 working days.</p>
      </section>
    </>
  );
}
