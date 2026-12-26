import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import Link from "next/link";
import { PAID_PLANS, PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import { company } from "@mailvanta/backend/site";
import { connection } from "next/server";
import { Icon, type IconName } from "@/components/Icon";
import { PageHero } from "../PageHero";
import "./about.css";

export const metadata: Metadata = pageMeta("/about", "About", "Why MailVayu exists, what we believe about email, who it is for, and how we keep your email IDs and data safe.");

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const most = Math.max(...PAID_PLANS.map((p) => p.maxAccounts));
const cheapest = Math.min(...PAID_PLANS.map((p) => p.monthly));

const facts: [string, string][] = [
  ["₹1", `${TRIAL_DAYS}-day trial of Pro`],
  [String(most), "email IDs on one account"],
  [inr(cheapest), "plans start, per month"],
  ["1", "inbox for every reply"],
];

const values: { icon: IconName; title: string; text: string }[] = [
  { icon: "contacts", title: "People come first", text: "Email people who want to hear from you, and make it easy for anyone to say no. Every email carries an unsubscribe link and your postal address." },
  { icon: "clock", title: "Protect your email IDs", text: "Good sending is slow and steady. We pace every email, respect each ID’s daily limit and stop at bounces, so your addresses keep their good name." },
  { icon: "admin", title: "Your data is yours", text: "Contacts, campaigns and replies stay inside your workspace. Email passwords are encrypted and never shown again, not even to us." },
  { icon: "billing", title: "Fair prices in rupees", text: "Simple monthly plans in rupees with no hidden charges, UPI AutoPay or card, and unlimited contacts. You pay for how many email IDs you connect." },
];

const audiences: { icon: IconName; title: string; text: string }[] = [
  { icon: "workspace", title: "Agencies", text: "Run outreach for several clients from many email IDs, with a team and one inbox." },
  { icon: "megaphone", title: "Sales teams", text: "Reach new leads, follow every reply and mark who is interested or ready to meet." },
  { icon: "account", title: "Small businesses", text: "Tell customers about offers and updates without paying in dollars." },
  { icon: "campaign", title: "Founders", text: "Start conversations with your first customers, investors and partners." },
];

const promises = [
  "A one-click unsubscribe link and your postal address in every email.",
  "Unsubscribed and bounced addresses are never emailed again.",
  "Each email ID sends only up to its own daily limit, spread through the day.",
  "Email passwords and sign-in tokens are encrypted before they are stored.",
  "Every request is limited to your own workspace.",
  "One login works on one device at a time, so accounts aren’t shared.",
];

export default async function About() {
  await connection();
  const c = company();
  return (
    <>
      <PageHero art="about" label="About" title={<>Email outreach <span>without the busywork</span></>}>
        MailVayu helps growing businesses and agencies reach customers by email, from many email IDs at once, with every reply in one place.
      </PageHero>

      <section className="wrap about-story">
        <div>
          <p className="kicker">Our story</p>
          <h2>Why we built MailVayu</h2>
          <p>Sending to hundreds of customers from one mailbox runs into daily limits fast. Spread the work over several mailboxes and a new problem appears: replies scattered across inboxes, and nobody sure who has already answered.</p>
          <p>The tools that solve this are often priced in dollars and built for someone else’s market. We wanted something simple, careful with your email IDs, and priced in rupees.</p>
        </div>
        <article className="letter" aria-label="A note from the MailVayu team">
          <span className="letter-stamp" aria-hidden="true"><Icon name="sent" size={22} /></span>
          <p className="letter-hi">Hello from the MailVayu team,</p>
          <p>We share each campaign across your email IDs, keep every one of them inside a safe daily limit, and bring every reply back into one inbox.</p>
          <p>No tricks to dodge spam filters, no buying lists. Just steady, honest email to people who want to hear from you.</p>
          <p className="letter-sign">With care,<br /><b>Team MailVayu</b></p>
        </article>
      </section>

      <section className="about-facts">
        <div className="wrap">
          <p className="kicker">At a glance</p>
          <h2>MailVayu in four numbers</h2>
          <ul>
            {facts.map(([n, label]) => <li key={label}><b>{n}</b><span>{label}</span></li>)}
          </ul>
        </div>
      </section>

      <section className="wrap about-values">
        <p className="kicker">What we believe</p>
        <h2>Four ideas behind every feature</h2>
        <div className="values-grid">
          {values.map((v) => (
            <article key={v.title}>
              <span className="value-icon"><Icon name={v.icon} size={24} /></span>
              <h3>{v.title}</h3>
              <p>{v.text}</p>
              <Icon name={v.icon} size={120} />
            </article>
          ))}
        </div>
      </section>

      <section className="wrap about-for">
        <p className="kicker">Who it is for</p>
        <h2>Made for people who live in their inbox</h2>
        <div className="tags">
          {audiences.map((a) => (
            <article key={a.title} className="tag">
              <span className="tag-hole" aria-hidden="true" />
              <span className="tag-icon"><Icon name={a.icon} size={22} /></span>
              <h3>{a.title}</h3>
              <p>{a.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="wrap about-promise">
        <div>
          <p className="kicker">Our promise</p>
          <h2>How we keep your email safe</h2>
          <p>Good email outreach protects three things: the people you write to, your email IDs, and your data. These are built in, on every plan.</p>
          <Link className="btn" href="/how-it-works">See how it works <Icon name="arrow" size={17} /></Link>
        </div>
        <ul>{promises.map((p) => <li key={p}><Icon name="check" size={18} />{p}</li>)}</ul>
      </section>

      <section className="wrap about-who">
        <div className="who-card">
          <div>
            <p className="kicker">Who we are</p>
            <h2>Get to know us</h2>
            <dl>
              <dt>Company</dt><dd>{c.legalName}</dd>
              {c.address && <><dt>Address</dt><dd>{c.address}</dd></>}
              {c.email && <><dt>Email</dt><dd><a className="link" href={`mailto:${c.email}`}>{c.email}</a></dd></>}
              {c.phone && <><dt>Phone</dt><dd><a className="link" href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}>{c.phone}</a></dd></>}
              <dt>Based in</dt><dd>{c.jurisdiction}</dd>
            </dl>
          </div>
          <div className="who-actions">
            <p>We’d love to hear from you, whether you have a question, an idea or a partnership in mind.</p>
            <Link className="btn" href="/contact">Get in touch <Icon name="arrow" size={17} /></Link>
            <Link className="btn outline" href="/faq">Read the FAQ</Link>
          </div>
        </div>
      </section>

      <section className="closing">
        <div className="wrap">
          <h2>Try MailVayu for {TRIAL_DAYS} days for ₹1</h2>
          <Link className="btn" href="/register">Start your trial <Icon name="sent" size={18} /></Link>
        </div>
      </section>
    </>
  );
}
