import type { Metadata } from "next";
import Link from "next/link";
import { FEATURED_PLAN, PAID_PLANS, PER_ID_DAILY, PLANS, TRIAL_DAYS, TRIAL_PLAN } from "@mailvanta/backend/plans";
import { Icon } from "@/components/Icon";
import { PageHero } from "../PageHero";
import "./pricing.css";

export const metadata: Metadata = { title: "Pricing" };

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default function Pricing() {
  return (
    <section className="pricing">
      <PageHero art="pricing" label="Pricing" title={<>Choose <span>your plan</span></>}>
        Pick a plan by how many email IDs you have. Connect any email: Gmail, Outlook, Yahoo or your business email. Unlimited contacts on every plan, monthly, no hidden charges.
      </PageHero>
      <div className="wrap">
        <div className="plans">
          {PAID_PLANS.map((p) => {
            const featured = p.id === FEATURED_PLAN;
            return (
              <section key={p.id} className={`plan${featured ? " featured" : ""}${p.id === TRIAL_PLAN ? " has-trial" : ""}`}>
                <div className="between"><h2>{p.name}</h2>{p.id === TRIAL_PLAN && <span className="trial-tag">₹1 trial<small>7 days</small></span>}</div>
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
