import type { Metadata } from "next";
import Link from "next/link";
import { PAID_PLANS, PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import "../pages.css";

export const metadata: Metadata = { title: "Questions and answers", description: "Answers about MailVanta: email IDs, sending limits, replies, pricing, the ₹1 trial, cancelling and your data." };

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const groups: [string, [string, string][]][] = [
  ["Getting started", [
    ["What do I need to start?", "An email address to send from (Gmail, Google Workspace, Microsoft 365, Zoho or any provider with SMTP), a list of contacts as a CSV file, and your company’s postal address for the bottom of each email."],
    ["How do I connect a Gmail address?", "Turn on 2-Step Verification in your Google account, create an App Password, and paste it into MailVanta. Where sign-in with Google is switched on, you can use that instead and skip the App Password."],
    ["What should my CSV file look like?", "The first row holds column names and one of them is “Email”. “First name”, “Last name”, “Name” and “Company” are read too. In Excel use Save As → CSV UTF-8; in Google Sheets use File → Download → CSV."],
  ]],
  ["Sending", [
    ["How many emails can I send a day?", "Each email ID sends up to the daily limit you set, within what its provider allows (about 500 for regular Gmail, 2,000 for Google Workspace). Connect more IDs to send more; a campaign is shared between them."],
    ["Will my emails land in spam?", "MailVanta spaces emails out, stops at your limits, skips bounced and unsubscribed addresses and adds proper unsubscribe headers. Start new email IDs low (50 to 100 a day) and raise slowly, set up SPF, DKIM and DMARC on your domain, and send to people who expect to hear from you."],
    ["Can I email anyone I like?", "Send only to people who agreed to hear from you or who have a real business reason to. Every email carries your address and an unsubscribe link, and people who unsubscribe are never emailed again. Laws differ by country; in Canada, for example, you need consent first."],
    ["What happens if someone replies?", "If the email ID has IMAP (Gmail, Workspace, Microsoft 365 and Zoho do), the reply appears in MailVanta’s Inbox a few minutes later, under the email you sent."],
  ]],
  ["Plans and billing", [
    ["How much does it cost?", `${PAID_PLANS.map((p) => `${p.name} ${inr(p.monthly)} a month for ${p.maxAccounts} email IDs`).join(", ")}, plus 18% GST. Yearly plans cost 10 months’ price for 12.`],
    ["How does the ₹1 trial work?", `You pay ₹1 and set up auto-pay with your card or UPI. For ${TRIAL_DAYS} days you can use ${PLANS.trial.maxAccounts} email IDs at up to ${PLANS.trial.maxDailyPerAccount} emails a day each. After ${TRIAL_DAYS} days Pro starts at ${inr(PLANS.pro.monthly)} a month plus GST unless you cancel. You get a reminder before every charge.`],
    ["How do I cancel?", "Open Billing in the app and choose Cancel. During the trial nothing more is charged. On a paid plan it keeps working until the end of the month you paid for."],
    ["Do you give refunds?", "See our refund policy for the details."],
  ]],
  ["Security and data", [
    ["Are my email passwords safe?", "They are encrypted before they are stored and are never shown again, not even to our team in the app."],
    ["Who can see my contacts?", "Only people in your workspace. Every request is limited to your own workspace."],
    ["Can I delete my data?", "Yes. Delete contacts and campaigns yourself, or ask us to delete your account and everything in it."],
  ]],
];

export default function Faq() {
  return (
    <>
      <section className="wrap page-hero"><p className="kicker">Help</p><h1>Questions and answers</h1><p>Can’t find what you need? <Link className="link" href="/contact">Send us a message</Link>.</p></section>
      <section className="wrap faq">
        {groups.map(([title, items]) => (
          <div key={title} className="faq">
            <h2>{title}</h2>
            {items.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}{q === "Do you give refunds?" && <> <Link className="link" href="/refund">Refund policy</Link></>}</p></details>)}
          </div>
        ))}
      </section>
    </>
  );
}
