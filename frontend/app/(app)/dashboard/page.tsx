import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { SendsChart } from "@/components/SendsChart";
import { Badge, CampaignTable, PageHead, SampleNote, Stats } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { accounts, campaigns, num, pct } from "@/lib/sample";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Dashboard() {
  await requireUser();
  const sum = (k: "sent" | "opened" | "clicked") => campaigns.reduce((t, c) => t + c[k], 0);
  return (
    <>
      <PageHead title="Dashboard" text="How your December campaigns are doing." action={<Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>} />
      <SampleNote />
      <Stats items={[["Emails sent", num(sum("sent"))], ["Open rate", pct(sum("opened"), sum("sent"))], ["Click rate", pct(sum("clicked"), sum("sent"))], ["Scheduled", String(campaigns.filter((c) => c.status === "Scheduled").length)]]} />
      <div className="cols">
        <section className="panel"><h2>Emails sent, last 7 days</h2><SendsChart /></section>
        <section className="panel"><h2>Sending accounts</h2>
          <ul className="mini">{accounts.map((a) => <li key={a.email}><span>{a.email}</span><Badge>{a.state}</Badge></li>)}</ul>
          <Link className="link" href="/accounts">Manage accounts</Link>
        </section>
      </div>
      <section className="panel flush"><h2>Recent campaigns</h2><CampaignTable /></section>
    </>
  );
}
