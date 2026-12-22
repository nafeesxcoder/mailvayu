import Link from "next/link";
import { liveCampaigns } from "@mailvanta/backend/admin";
import { AdminNav, dateTime } from "@/components/admin/AdminNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, num, PageHead, pct } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { stopCampaign } from "@/lib/admin/actions";
import { campaignStatusLabel } from "@/lib/campaigns/format";

export const generateMetadata = () => adminTitle("Live campaigns · Admin");

export default async function LiveCampaigns({ searchParams }: PageProps<"/admin/campaigns">) {
  const user = await requirePlatformAdmin();
  const [rows, { done }] = await Promise.all([liveCampaigns(user), searchParams]);
  return (
    <>
      <PageHead title="Admin" text="Campaigns that are sending, scheduled or paused, across every workspace." />
      <AdminNav current="/admin/campaigns" />
      <Done text={done} />
      <section className="panel flush">
        {rows.length === 0 ? <div className="empty"><h2>Nothing is sending</h2><p>Campaigns appear here while they send or wait for their time.</p></div> : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Live campaigns"><table className="records">
            <thead><tr><th>Campaign</th><th>Workspace</th><th>Status</th><th className="n">Progress</th><th className="n">Bounced</th><th>Started</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id}>
                <td className="record-name"><strong>{c.name}</strong><small>{c.subject}</small></td>
                <td data-label="Workspace"><Link className="link" href={`/admin/workspaces/${c.workspaceId}`}>{c.workspace}</Link></td>
                <td data-label="Status"><Badge>{campaignStatusLabel[c.status]}</Badge></td>
                <td className="n" data-label="Progress">{num(c.sent)} / {num(c.total)}</td>
                <td className="n" data-label="Bounced">{pct(c.bounced, c.sent)}</td>
                <td data-label="Started">{dateTime(c.startedAt ?? c.scheduledAt)}</td>
                <td className="record-actions">{c.status !== "paused" && <form action={stopCampaign}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="back" value="/admin/campaigns" /><ConfirmButton className="btn outline danger small" message={`Pause “${c.name}”? Its workspace can resume it.`}>Pause</ConfirmButton></form>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
