import type { Metadata } from "next";
import Link from "next/link";
import { company } from "@mailvanta/backend/site";
import { connection } from "next/server";
import { PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import "../pages.css";

export const metadata: Metadata = { title: "Terms of service", description: "The terms for using MailVanta." };

export default async function Terms() {
  await connection();
  const c = company();
  const contact = c.email ? <a className="link" href={`mailto:${c.email}`}>{c.email}</a> : <Link className="link" href="/contact">our contact page</Link>;
  return (
    <>
      <section className="wrap page-hero"><p className="kicker">Legal</p><h1>Terms of service</h1></section>
      <section className="wrap doc">
        <p className="fine">Last updated {c.updated}</p>
        <p>These terms are an agreement between you and {c.legalName}{c.address ? ` (${c.address})` : ""} (“MailVanta”, “we”) for using the MailVanta website and service. By creating an account you agree to them. If you use MailVanta for a company, you agree for that company.</p>

        <h2>1. The service</h2>
        <p>MailVanta lets you store contacts, connect your own email accounts (“email IDs”), send email campaigns through them, and read replies. Emails are sent through the email IDs you connect; you remain the sender of every email.</p>

        <h2>2. Your account</h2>
        <ul>
          <li>Give accurate details and keep your password safe. One login is for one person and works on one device at a time.</li>
          <li>You are responsible for everything done in your workspace, including by people you invite.</li>
          <li>You must be at least 18 years old and able to enter a contract.</li>
        </ul>

        <h2>3. Acceptable use</h2>
        <p>You may only send email that you are allowed to send. You agree that you will not:</p>
        <ul>
          <li>email people without a lawful basis, such as their consent or a genuine business reason that the law of their country accepts;</li>
          <li>use bought, rented or scraped lists of people who have not agreed to hear from you where the law requires consent (for example under Canada’s CASL);</li>
          <li>hide who you are, use misleading subject lines, or remove the unsubscribe link and postal address MailVanta adds;</li>
          <li>send phishing, malware, fraud, illegal content, or anything that infringes others’ rights;</li>
          <li>break the terms of your email provider, or try to get around sending limits or spam filters;</li>
          <li>try to access other workspaces, overload the service, or reverse engineer it.</li>
        </ul>
        <p>We may pause a workspace, a campaign or an email ID straight away if we see high bounce or complaint rates or other signs of misuse, and close accounts that break these terms. Where we can, we will tell you why.</p>

        <h2>4. Your data</h2>
        <p>Your contacts, campaigns and mail stay yours. You give us permission to store and process them only to run the service for you. You confirm you have the right to give us that data. How we handle personal data is in our <Link className="link" href="/privacy">privacy policy</Link>.</p>

        <h2>5. Plans, trial and payment</h2>
        <ul>
          <li>Prices are in Indian rupees per month, plus 18% GST, as shown on the <Link className="link" href="/pricing">pricing page</Link>.</li>
          <li>The trial costs ₹1 and lasts {TRIAL_DAYS} days, with {PLANS.trial.maxAccounts} email IDs. When you start it you set up auto-pay. Unless you cancel before it ends, the Pro plan begins and is charged automatically every month.</li>
          <li>Paid plans renew automatically each month (or year) until cancelled. You receive a notice before each automatic charge.</li>
          <li>Payments are processed by Razorpay. We never see or store your card or UPI details.</li>
          <li>If a payment fails, sending stops until it is paid. We may change prices with 30 days’ notice; the new price applies from your next renewal.</li>
        </ul>

        <h2>6. Cancelling</h2>
        <p>You can cancel any time from the Billing page. Cancelling during the trial ends it at once and nothing more is charged. On a paid plan the service keeps working until the end of the period you paid for. Refunds are covered by our <Link className="link" href="/refund">refund policy</Link>.</p>

        <h2>7. Availability</h2>
        <p>We work to keep MailVanta running and your data safe, but the service is provided “as is”. Delivery of email also depends on your email providers and the receiving servers, which we don’t control, so we can’t promise that every email arrives or lands in the inbox.</p>

        <h2>8. Liability</h2>
        <p>To the extent the law allows, we are not liable for indirect or consequential losses such as lost profit, and our total liability is limited to the amount you paid us in the three months before the claim. You agree to cover our losses from claims caused by email you sent or content you uploaded in breach of these terms.</p>

        <h2>9. Changes and ending</h2>
        <p>We may update these terms; we will tell you about important changes by email or in the app before they apply. You may stop using MailVanta at any time. When an account is closed, its data is deleted after 30 days unless the law requires us to keep it.</p>

        <h2>10. Law</h2>
        <p>These terms are governed by the laws of {c.jurisdiction}. Disputes go to the courts there.</p>

        <h2>Contact</h2>
        <p>Questions about these terms: {contact}.</p>
      </section>
    </>
  );
}
