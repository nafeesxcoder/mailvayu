import type { Metadata } from "next";
import Link from "next/link";
import { PAID_PLANS, PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import { Icon } from "@/components/Icon";
import { PageHero } from "../PageHero";
import "./pricing.css";

export const metadata: Metadata = { title: "Pricing" };

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default function Pricing() {
  return (
    <section className="pricing">
      <PageHero art="pricing" label="Pricing" title={<>Choose <span>your plan</span></>}>
        Unlimited contacts and emails on every plan. Choose how many email accounts you want to connect. Prices are monthly, plus 18% GST.
      </PageHero>
      <div className="wrap">
        <div className="plans">
          {PAID_PLANS.map((p) => {
            const featured = p.id === "pro";
            return (
              <section key={p.id} className={featured ? "plan featured" : "plan"}>
                <div className="between"><h2>{p.name}</h2>{featured && <span className="trial-tag">₹1 trial<small>7 days</small></span>}</div>
                <p>{p.blurb}</p>
                <p className="price"><b>{inr(p.monthly)}</b> / month</p>
                <Link className={featured ? "btn" : "btn outline"} href="/register">Choose {p.name}<Icon name="sent" size={17} /></Link>
                <ul>
                  {[`${p.maxAccounts} email IDs`, "Unlimited contacts and emails", "One inbox for all replies", `${inr(p.yearly)} yearly with 2 months free`].map((i) => <li key={i}><Icon name="check" size={17} />{i}</li>)}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="trial-note">
          <Icon name="calendar" size={22} />
          <p>Try Pro for {TRIAL_DAYS} days for ₹1 with {PLANS.trial.maxAccounts} email IDs. After the trial, Pro renews at {inr(PLANS.pro.monthly)} a month plus GST until you cancel. We remind you before every charge.</p>
        </div>
      </div>
    </section>
  );
}
