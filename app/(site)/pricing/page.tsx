import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { plans } from "@/lib/sample";

export const metadata: Metadata = { title: "Pricing" };

export default function Pricing() {
  return (
    <div className="wrap pricing">
      <h1>Pay for what you send</h1>
      <p className="lede">Every plan includes the campaign builder and reports. Change plan whenever your list grows.</p>
      <div className="plans">
        {plans.map((p) => (
          <section key={p.name} className={p.featured ? "plan featured" : "plan"}>
            <h2>{p.name}</h2>
            <p>{p.blurb}</p>
            <p className="price"><b>${p.price}</b> per month</p>
            <Link className={p.featured ? "btn light" : "btn outline"} href="/register">Choose {p.name}</Link>
            <ul>{p.items.map((i) => <li key={i}><Icon name="check" size={18} />{i}</li>)}</ul>
          </section>
        ))}
      </div>
    </div>
  );
}
