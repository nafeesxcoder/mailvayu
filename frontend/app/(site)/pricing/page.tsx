import type { Metadata } from "next";
import Link from "next/link";
import { PAID_PLANS, PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import { Icon } from "@/components/Icon";

export const metadata: Metadata = { title: "Pricing" };

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default function Pricing() {
  return (
    <div className="wrap pricing">
      <h1>Simple pricing in rupees</h1>
      <p className="lede">Every plan includes unlimited contacts and emails. Plans differ in how many email IDs you can connect. Prices are per month, plus 18% GST.</p>
      <div className="plans">
        {PAID_PLANS.map((p) => {
          const featured = p.id === "pro";
          return (
            <section key={p.id} className={featured ? "plan featured" : "plan"}>
              <h2>{p.name}</h2>
              <p>{p.blurb}</p>
              <p className="price"><b>{inr(p.monthly)}</b> per month</p>
              <Link className={featured ? "btn light" : "btn outline"} href="/register">Choose {p.name}</Link>
              <ul>
                {[`${p.maxAccounts} email IDs`, "Unlimited contacts and emails", "Replies from all IDs in one inbox", `Or ${inr(p.yearly)} a year: 2 months free`].map((i) => <li key={i}><Icon name="check" size={18} />{i}</li>)}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="trial-note">Try Pro for {TRIAL_DAYS} days for ₹1, with {PLANS.trial.maxAccounts} email IDs. After the trial, Pro renews at {inr(PLANS.pro.monthly)} a month plus GST until you cancel. We remind you before every charge.</p>
    </div>
  );
}
