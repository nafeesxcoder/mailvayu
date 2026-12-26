import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import Link from "next/link";
import { PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import { Icon, type IconName } from "@/components/Icon";
import { PageHero } from "../PageHero";
import "./features.css";

export const metadata: Metadata = pageMeta("/features", "Features: multi-account sending, shared inbox and reports", "Everything MailVayu does: send one campaign from many Gmail and Outlook IDs, a daily limit per ID, one inbox for replies, clean contact lists, paced sending, reports and teams.");

const sections: { icon: IconName; title: string; points: string[] }[] = [
  { icon: "account", title: "Many email IDs, one campaign", points: [
    "Connect Gmail, Google Workspace, Microsoft 365, Zoho or any SMTP server, with an App Password or by signing in with Google or Microsoft.",
    "Each email ID gets its own daily limit, kept within what its provider allows.",
    "A campaign is shared between the IDs you choose, and each person keeps hearing from the same ID.",
    "When every ID reaches today’s limit, the rest go out tomorrow by themselves.",
    "Passwords are encrypted and never shown again.",
  ] },
  { icon: "campaign", title: "Campaign builder", points: [
    "Choose a sender and a contact list on one screen.",
    "Write the subject and message, then attach files if needed.",
    "Save a draft and find it again using the campaign filters.",
    "Send now or schedule for later. Pause, resume or cancel at any time.",
  ] },
  { icon: "contacts", title: "Contacts and lists", points: [
    "Import a CSV from Excel, Google Sheets or your CRM, up to 50,000 contacts at a time.",
    "Repeated and invalid addresses are caught and listed with their row numbers.",
    "Group contacts into lists, search, filter and edit them.",
    "Each contact keeps a record of where it came from, such as the file it was imported from.",
  ] },
  { icon: "inbox", title: "One inbox for every reply", points: [
    "Replies from all your email IDs in one place, read from each mailbox over IMAP.",
    "The campaign email sits above the reply, like a thread in Gmail.",
    "Reply from MailVayu in the same thread, write new emails and download attachments.",
    "Mark people as Interested, Meeting booked, Not now or Not interested, and filter by it.",
    "See the spam folder too, and move real mail back to the inbox.",
  ] },
  { icon: "sent", title: "Sent folder and reports", points: [
    "Every email sent, with what happened to it: opened, clicked, replied, bounced or unsubscribed.",
    "Open any sent email to see exactly what that person received.",
    "View campaign reports by email ID and switch between 7 and 30 days on the dashboard.",
  ] },
  { icon: "check", title: "Sending that protects your IDs", points: [
    "Emails are spaced through the day, never fired all at once.",
    "Temporary failures are retried; refused addresses are treated as bounces and never emailed again.",
    "A one-click unsubscribe link and your postal address in every email, as the law expects.",
    "Unsubscribed and bounced addresses are skipped in every future campaign.",
  ] },
  { icon: "team", title: "Teams", points: [
    "Invite colleagues by email as admins or members.",
    "Owners and admins manage the team, billing and settings; members run campaigns and the inbox.",
    "One login works on one device at a time, so accounts aren’t shared.",
  ] },
  { icon: "billing", title: "Simple billing in rupees", points: [
    `Try MailVayu for ${TRIAL_DAYS} days for ₹1 with ${PLANS.trial.maxAccounts} email IDs.`,
    "Pay by card or UPI AutoPay through Razorpay. Change plan or cancel any time.",
    "Unlimited contacts and emails on every plan. Plans differ in how many email IDs you can connect.",
  ] },
];

export default function Features() {
  return (
    <>
      <PageHero art="features" label="Features" title={<>Everything you need to <span>reach more customers</span> by email</>}>
        MailVayu handles the careful parts of email outreach, from sharing sends across your email IDs to keeping every reply in one inbox.
      </PageHero>
      <section className="wrap envelope-grid">
        {sections.map((s) => (
          <article className="envelope" key={s.title}>
            <span className="envelope-seal" aria-hidden="true"><Icon name={s.icon} size={22} /></span>
            <h2>{s.title}</h2>
            <ul>{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
          </article>
        ))}
      </section>
      <section className="closing">
        <div className="wrap">
          <h2>Start your {TRIAL_DAYS}-day trial for ₹1</h2>
          <Link className="btn" href="/register">Create an account <Icon name="sent" size={18} /></Link>
        </div>
      </section>
    </>
  );
}
