import type { Metadata } from "next";
import { JsonLd, pageMeta, softwareLd } from "@/lib/seo";
import Link from "next/link";
import { FEATURED_PLAN, PAID_PLANS, PER_ID_DAILY, PLANS, TRIAL_DAYS, TRIAL_PLAN } from "@mailvanta/backend/plans";
import { Icon } from "@/components/Icon";
import { PageHero } from "../PageHero";
import "./pricing.css";

const cheapest = PAID_PLANS[0];
const biggest = PAID_PLANS[PAID_PLANS.length - 1];
export const metadata: Metadata = pageMeta(
  "/pricing",
  `Pricing: plans from ₹${cheapest.monthly} a month`,
  `MailVayu pricing in rupees. Plans from ₹${cheapest.monthly} a month for ${cheapest.maxAccounts} email IDs up to ${biggest.maxAccounts.toLocaleString("en-IN")} IDs, unlimited contacts on every plan, and a ${TRIAL_DAYS}-day trial for ₹1.`,
);

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default function Pricing() {
  return (
    <section className="pricing">
      <JsonLd data={softwareLd} />
      <PageHero art="pricing" label="Pricing" title={<>Choose <span>your plan</span></>}>
        Choose by the number of email accounts you need. Every monthly plan includes unlimited contacts.
      </PageHero>
      <div className="wrap">
        <div className="plans">
          {PAID_PLANS.map((p) => {
            const featured = p.id === FEATURED_PLAN;
            return (
              <section key={p.id} className={featured ? "plan featured" : "plan"}>
                <div className="between"><h2>{p.name}</h2>{p.id === TRIAL_PLAN && <span className="trial-tag">₹1 for {TRIAL_DAYS} days</span>}</div>
                <p>{p.blurb}</p>
                <p className="price"><b>{inr(p.monthly)}</b> / month</p>
                <Link className={featured ? "btn" : "btn outline"} href="/register">Choose {p.name}<Icon name="sent" size={17} /></Link>
                <ul>
                  {[`${p.maxAccounts.toLocaleString("en-IN")} email IDs`, `About ${(p.maxAccounts * PER_ID_DAILY).toLocaleString("en-IN")} emails a day`, "Unlimited contacts", "One inbox for all replies"].map((i) => <li key={i}><Icon name="check" size={17} />{i}</li>)}
                </ul>
              </section>
            );
          })}
        </div>
        <p className="per-id-note">MailVayu sends safely from every email ID: about 90 emails a day from Gmail, about 80 from Outlook and Yahoo, and up to 300 from business email. New email IDs build up to this over two weeks.</p>
        <div className="trial-note">
          <Icon name="calendar" size={22} />
          <p>Try MailVayu for {TRIAL_DAYS} days for ₹1 with {PLANS.trial.maxAccounts} email IDs. After the trial, {PLANS[TRIAL_PLAN].name} renews at {inr(PLANS[TRIAL_PLAN].monthly)} a month until you cancel. We remind you before every charge.</p>
        </div>
      </div>
    </section>
  );
}
