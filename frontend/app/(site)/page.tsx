import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd, pageMeta, softwareLd } from "@/lib/seo";
import { FEATURED_PLAN, PAID_PLANS, PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import { Icon } from "@/components/Icon";
import { Providers } from "@/components/Providers";
import { HomeAbout, HomeContact, HomeFaq, MoreLink } from "./HomeSections";

const features = [
  { icon: "account", title: "Multiple senders", text: "Send one campaign from multiple email accounts. Set a daily limit for each address." },
  { icon: "inbox", title: "One shared inbox", text: "See replies alongside the campaigns that started them. Respond and mark interested leads." },
  { icon: "contacts", title: "Clean contact lists", text: "Import a CSV from Excel or Google Sheets. MailVayu skips duplicates, invalid addresses and unsubscribed contacts." },
  { icon: "clock", title: "Paced delivery", text: "MailVayu spaces emails throughout the day, retries temporary failures and stops sending to bounced addresses." },
] as const;

const steps = [
  ["Choose your audience", "Select a contact list and choose which email accounts to send from."],
  ["Write your email", "Add a subject, write your message and attach any files you want to share."],
  ["Review and send", "Send now or choose Send later to schedule your campaign. Each email includes your postal address and an unsubscribe link."],
];

export const metadata: Metadata = {
  ...pageMeta(
    "/",
    "MailVayu: Send email campaigns from multiple Gmail and Outlook IDs",
    `Cold email and campaign software. Send one campaign from hundreds of Gmail and Outlook email IDs, a daily limit for each ID, paced sending and one inbox for every reply. Try ${TRIAL_DAYS} days for ₹1.`,
  ),
  title: { absolute: "MailVayu: Send email campaigns from multiple Gmail and Outlook IDs" },
};

export default function Home() {
  return (
    <>
      <JsonLd data={softwareLd} />
      <section className="hero">
        <div className="wrap">
          <div className="hero-copy">
            <p className="eyebrow"><Icon name="campaign" size={16} />Email campaigns for growing teams</p>
            <h1>Smarter email.<br /><span>Better reach.</span></h1>
            <p>Send from multiple email accounts, manage replies in one inbox, and track every campaign.</p>
            <div className="row">
              <Link className="btn" href="/register">Try {TRIAL_DAYS} days for ₹1 <Icon name="sent" size={19} /></Link>
              <Link className="btn outline" href="/pricing">See pricing</Link>
            </div>
          </div>
        </div>
      </section>
      <Providers />

      <section id="product" className="wrap features">
        <p className="kicker">Product</p>
        <h2>Everything you need to run a campaign</h2>
        <div className="feature-grid">
          {features.map((f) => (
            <article key={f.title}>
              <span className="feature-icon"><Icon name={f.icon} size={25} /></span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
        <MoreLink href="/features">See all features</MoreLink>
      </section>

      <section id="how" className="how">
        <div className="wrap">
          <div className="sample-mail" aria-hidden="true">
            <div className="sample-sheet">
              <div className="between"><Icon name="account" size={22} /><span><Icon name="check" size={15} />Sent</span></div>
              <h3>Our spring collection is here</h3>
              <p>Hi Aditi,</p>
              <p>Here’s a first look at the new collection. We saved a few of our favourites for you.</p>
              <b>Explore the collection <Icon name="arrow" size={15} /></b>
            </div>
          </div>
          <div>
            <p className="kicker">How it works</p>
            <h2>From draft to inbox in three steps</h2>
            <ol>{steps.map(([title, detail]) => <li key={title}><h3>{title}</h3><p>{detail}</p></li>)}</ol>
            <MoreLink href="/how-it-works">See the full guide</MoreLink>
          </div>
        </div>
      </section>

      <section className="wrap home-plans">
        <p className="kicker">Pricing</p>
        <h2>Simple plans in rupees</h2>
        <p>Every plan includes unlimited contacts and emails.</p>
        <div className="mini-plans">
          {PAID_PLANS.map((p) => (
            <Link key={p.id} href="/pricing" className={p.id === FEATURED_PLAN ? "mini-plan featured" : "mini-plan"}>
              <div className="between"><h3>{p.name}</h3><Icon name="arrow" /></div>
              <p className="price"><b>₹{p.monthly.toLocaleString("en-IN")}</b> / month</p>
              <p>{p.maxAccounts} email IDs</p>
            </Link>
          ))}
        </div>
        <p className="fine">Monthly prices, no hidden charges. Start with a {TRIAL_DAYS}-day trial for ₹1 with {PLANS.trial.maxAccounts} email IDs.</p>
        <MoreLink href="/pricing">Compare plans</MoreLink>
      </section>

      <HomeAbout />
      <HomeFaq />
      <HomeContact />

      <section className="closing">
        <div className="wrap">
          <h2>Send your first campaign with MailVayu</h2>
          <Link className="btn" href="/register">Start for ₹1 <Icon name="sent" size={18} /></Link>
        </div>
      </section>
    </>
  );
}
