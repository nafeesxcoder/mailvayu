import type { Metadata } from "next";
import Link from "next/link";
import { listAccounts } from "@mailvanta/backend/accounts";
import { listCampaigns } from "@mailvanta/backend/campaigns";
import { dashboard } from "@mailvanta/backend/reports";
import { statusLabel } from "@/components/accounts/labels";
import { Icon } from "@/components/Icon";
import { SendsChart } from "@/components/SendsChart";
import { Badge, CampaignTable, num, PageHead, pct, Stats } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { toRow } from "@/lib/campaigns/format";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const { workspace } = await requireUser();
  const [accounts, recent, { totals: t, week, scheduled }] = await Promise.all([listAccounts(workspace.id), listCampaigns(workspace.id, 5), dashboard(workspace.id)]);
  return (
    <>
      <PageHead title="Dashboard" text="How your campaigns did in the last 30 days." action={<Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>} />
      <Stats items={[["Emails sent", num(t.sent)], ["Open rate", pct(t.opened, t.sent)], ["Click rate", pct(t.clicked, t.sent)], ["Reply rate", pct(t.replied, t.sent)]]} />
      <Stats items={[["Bounced", num(t.bounced)], ["Unsubscribed", num(t.unsubscribed)], ["Scheduled campaigns", num(scheduled)], ["Email IDs", num(accounts.length)]]} />
      <div className="cols">
        <section className="panel"><h2>Emails sent, last 7 days</h2>{week.some((d) => d.sent) ? <SendsChart days={week} /> : <p className="fine mini">Nothing sent this week yet.</p>}</section>
        <section className="panel"><h2>Sending accounts</h2>
          {accounts.length
            ? <ul className="mini">{accounts.slice(0, 5).map((a) => <li key={a.id}><span>{a.email}</span><Badge>{statusLabel[a.status]}</Badge></li>)}</ul>
            : <p className="fine mini">No email IDs connected yet.</p>}
          <Link className="link" href="/accounts">{accounts.length ? (accounts.length > 5 ? `See all ${accounts.length}` : "Manage accounts") : "Connect an email ID"}</Link>
        </section>
      </div>
      <section className="panel flush"><h2>Recent campaigns</h2>
        {recent.length ? <CampaignTable rows={recent.map(toRow)} /> : <p className="fine pad">No campaigns yet. <Link className="link" href="/campaigns/new">Write your first one</Link></p>}
      </section>
    </>
  );
}
