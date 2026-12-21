import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { SendsChart } from "@/components/SendsChart";
import { Badge, CampaignTable, PageHead, SampleNote, Stats } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { listAccounts } from "@mailvanta/backend/accounts";
import { statusLabel } from "@/components/accounts/labels";
import { campaigns, num, pct } from "@/lib/sample";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const { workspace } = await requireUser();
  const accounts = await listAccounts(workspace.id);
  const sum = (k: "sent" | "opened" | "clicked") => campaigns.reduce((t, c) => t + c[k], 0);
  return (
    <>
      <PageHead title="Dashboard" text="How your December campaigns are doing." action={<Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>} />
      <SampleNote />
      <Stats items={[["Emails sent", num(sum("sent"))], ["Open rate", pct(sum("opened"), sum("sent"))], ["Click rate", pct(sum("clicked"), sum("sent"))], ["Scheduled", String(campaigns.filter((c) => c.status === "Scheduled").length)]]} />
      <div className="cols">
        <section className="panel"><h2>Emails sent, last 7 days</h2><SendsChart /></section>
        <section className="panel"><h2>Sending accounts</h2>
          {accounts.length
            ? <ul className="mini">{accounts.slice(0, 5).map((a) => <li key={a.id}><span>{a.email}</span><Badge>{statusLabel[a.status]}</Badge></li>)}</ul>
            : <p className="fine mini">No email IDs connected yet.</p>}
          <Link className="link" href="/accounts">{accounts.length ? (accounts.length > 5 ? `See all ${accounts.length}` : "Manage accounts") : "Connect an email ID"}</Link>
        </section>
      </div>
      <section className="panel flush"><h2>Recent campaigns</h2><CampaignTable /></section>
    </>
  );
}
