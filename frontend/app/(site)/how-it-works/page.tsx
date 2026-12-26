import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import Link from "next/link";
import { PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import { Icon, type IconName } from "@/components/Icon";
import { PageHero } from "../PageHero";
import "./how.css";

export const metadata: Metadata = pageMeta("/how-it-works", "How it works", "How MailVayu works, step by step: connect your email IDs, add contacts, write a campaign, send it across all your IDs and handle every reply in one inbox.");

const steps: { icon: IconName; title: string; text: string; points: string[] }[] = [
  { icon: "team", title: "Create your account", text: "Sign up with your work email and confirm it with the 6-digit code we send you.", points: [
    `Start a ${TRIAL_DAYS}-day trial for ₹1 with ${PLANS.trial.maxAccounts} email IDs.`,
    "Invite your team later, as admins or members.",
  ] },
  { icon: "account", title: "Connect your email IDs", text: "Add the email addresses you want to send from. MailVayu sends through them, so emails come from you, not from us.", points: [
    "Gmail, Google Workspace, Microsoft 365, Zoho or any SMTP server.",
    "Sign in with Google or Microsoft, or use an App Password.",
    "Give each ID a daily limit that stays within what its provider allows.",
  ] },
  { icon: "upload", title: "Add your contacts", text: "Import a CSV from Excel, Google Sheets or your CRM, or add people one by one.", points: [
    "Repeated and invalid addresses are caught, with their row numbers.",
    "Group people into lists for each campaign.",
    "Anyone who unsubscribed or bounced is skipped automatically.",
  ] },
  { icon: "write", title: "Write your campaign", text: "Open Campaigns and choose New campaign.", points: [
    "Choose the sender accounts and the contact list.",
    "Add a subject, write the message and attach any files.",
    "Save a draft, send now or pick a time with Send later.",
  ] },
  { icon: "campaign", title: "Send across all your IDs", text: "MailVayu splits the campaign between the email IDs you choose and spaces the emails through the day.", points: [
    "Each ID sends only up to its own daily limit.",
    "Each person keeps hearing from the same ID, so replies stay in one thread.",
    "Whatever is left after today’s limits goes out tomorrow by itself.",
  ] },
  { icon: "inbox", title: "Reply and track results", text: "Every reply from every ID lands in one inbox, and every email shows what happened to it.", points: [
    "Reply in the same thread, and mark people as Interested, Meeting booked or Not now.",
    "See who opened, clicked, replied, bounced or unsubscribed.",
    "Reports per campaign and per email ID.",
  ] },
];

const behind: { icon: IconName; title: string; text: string }[] = [
  { icon: "clock", title: "Paced sending", text: "Emails are spread out with a pause between each one, never fired all at once, to keep your IDs healthy." },
  { icon: "refresh", title: "Retries and bounces", text: "Temporary failures are tried again. Addresses that are refused are marked as bounced and never emailed again." },
  { icon: "check", title: "Unsubscribe built in", text: "Every email has a one-click unsubscribe link and your postal address, as the law expects." },
  { icon: "admin", title: "Your passwords stay safe", text: "Email passwords and sign-in tokens are encrypted, and never shown again after you save them." },
];

export default function HowItWorks() {
  return (
    <>
      <PageHero art="people" label="How it works" title={<>From your email IDs <span>to every inbox</span>, step by step</>}>
        Connect the email addresses you already use, add your contacts, and MailVayu shares each campaign across them, then brings every reply back to one inbox.
      </PageHero>

      <section className="wrap how-steps" aria-label="Steps">
        <ol>
          {steps.map((s, i) => (
            <li key={s.title} style={{ animationDelay: `${i * 70}ms` }}>
              <article className="ticket">
                <div className="ticket-stub" aria-hidden="true">
                  <small>Step</small>
                  <b>{String(i + 1).padStart(2, "0")}</b>
                  <Icon name={s.icon} size={22} />
                </div>
                <div className="ticket-body">
                  <h2>{s.title}</h2>
                  <p>{s.text}</p>
                  <ul>{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
                </div>
              </article>
            </li>
          ))}
        </ol>
      </section>

      <section className="wrap how-example">
        <div>
          <p className="kicker">An example</p>
          <h2>How fast does a campaign go out?</h2>
          <p>It depends on how many email IDs you use and each one’s daily limit. Add more IDs and the same campaign finishes sooner.</p>
        </div>
        <div className="how-math" aria-label="10 email IDs times 400 emails a day each equals 4,000 emails a day">
          <div><b>10</b><span>email IDs</span></div>
          <i aria-hidden="true">×</i>
          <div><b>400</b><span>emails a day each</span></div>
          <i aria-hidden="true">=</i>
          <div className="total"><b>4,000</b><span>emails a day</span></div>
        </div>
      </section>

      <section className="wrap how-behind">
        <p className="kicker">Behind the scenes</p>
        <h2>What MailVayu takes care of for you</h2>
        <div className="glow-grid">
          {behind.map((b, i) => (
            <article className="glow-card" key={b.title}>
              <div className="glow-top"><span className="glow-tile"><Icon name={b.icon} size={22} /></span><span className="glow-num" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span></div>
              <h3>{b.title}</h3>
              <p>{b.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="closing">
        <div className="wrap">
          <h2>Try every step yourself for ₹1</h2>
          <Link className="btn" href="/register">Start your {TRIAL_DAYS}-day trial <Icon name="sent" size={18} /></Link>
        </div>
      </section>
    </>
  );
}
