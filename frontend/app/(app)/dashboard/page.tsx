import type { Metadata } from "next";
import Link from "next/link";
import { listAccounts } from "@mailvanta/backend/accounts";
import { listCampaigns } from "@mailvanta/backend/campaigns";
import { dashboard } from "@mailvanta/backend/reports";
import { statusLabel } from "@/components/accounts/labels";
import { Icon } from "@/components/Icon";
import { SendsChart } from "@/components/SendsChart";
import { Badge, CampaignTable, EmptyArt, num, PageHead, pct, Stats } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { toRow } from "@/lib/campaigns/format";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const { workspace } = await requireUser();
  const [accounts, recent, { totals: t, week, scheduled }] = await Promise.all([listAccounts(workspace.id), listCampaigns(workspace.id, 5), dashboard(workspace.id)]);
  return (
    <>
      <PageHead art="features" title="Dashboard" text="Campaign performance over the last 30 days." action={<Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>} />
      <Stats items={[["Emails sent", num(t.sent), "campaign"], ["Open rate", pct(t.opened, t.sent), "open"], ["Click rate", pct(t.clicked, t.sent), "pointer"], ["Reply rate", pct(t.replied, t.sent), "reply"]]} />
      <Stats compact items={[["Bounced", num(t.bounced)], ["Unsubscribed", num(t.unsubscribed)], ["Scheduled campaigns", num(scheduled)], ["Email IDs", num(accounts.length)]]} />
      <div className="cols dashboard-panels">
        <section className="panel activity">
          <div className="panel-heading">
            <h2>Emails sent</h2>
            <span className="fine"><Icon name="calendar" size={16} />Last 7 days</span>
          </div>
          <SendsChart days={week} />
        </section>
        <section className="panel senders">
          <div className="panel-heading">
            <h2>Sending accounts</h2>
            {accounts.length > 0 && <Link className="link" href="/accounts">{accounts.length > 5 ? `See all ${accounts.length}` : "Manage"}<Icon name="arrow" size={16} /></Link>}
          </div>
          {accounts.length
            ? <ul className="mini">{accounts.slice(0, 5).map((a) => <li key={a.id}><span>{a.email}</span><Badge>{statusLabel[a.status]}</Badge></li>)}</ul>
            : <div className="empty">
                <EmptyArt name="inbox" />
                <p>No email IDs connected yet.</p>
                <Link className="link" href="/accounts">Connect an email ID <Icon name="arrow" size={16} /></Link>
              </div>}
        </section>
      </div>
      <section className="panel flush recent">
        <div className="panel-heading">
          <h2>Recent campaigns</h2>
          {recent.length > 0 && <Link href="/campaigns" className="link">View all <Icon name="arrow" size={16} /></Link>}
        </div>
        {recent.length ? <CampaignTable rows={recent.map(toRow)} /> :
          <div className="empty">
            <EmptyArt name="campaign" />
            <p>No campaigns yet. <Link className="link" href="/campaigns/new">Write your first one</Link></p>
          </div>}
      </section>
    </>
  );
}
