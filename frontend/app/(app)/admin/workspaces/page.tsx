import Link from "next/link";
import { listWorkspaces } from "@mailvanta/backend/admin";
import { AdminNav, billingLabel, dateOnly } from "@/components/admin/AdminNav";
import { Badge, num, PageHead, pct } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";

export const generateMetadata = () => adminTitle("Workspaces · Admin");
const FILTERS = [["", "All"], ["flagged", "To check"], ["active", "Paying"], ["trialing", "Trial"], ["past_due", "Payment failed"], ["none", "No plan"], ["manual", "Set by admin"], ["paused", "Paused"]] as const;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function Workspaces({ searchParams }: PageProps<"/admin/workspaces">) {
  const user = await requirePlatformAdmin();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100), filter = one(sp.f), page = Number(one(sp.page)) || 1;
  const { rows, hasMore } = await listWorkspaces(user, { q, filter, page });
  const link = (p: number) => `/admin/workspaces?${new URLSearchParams({ ...(q && { q }), ...(filter && { f: filter }), page: String(p) })}`;
  return (
    <>
      <PageHead title="Admin" text="Every workspace on MailVanta." />
      <AdminNav current="/admin/workspaces" />
      <nav className="chips" aria-label="Filter">{FILTERS.map(([f, label]) => <Link key={f} href={`/admin/workspaces${f ? `?f=${f}` : ""}`} aria-current={f === filter ? "page" : undefined}>{label}</Link>)}</nav>
      <form className="toolbar" role="search">
        {filter && <input type="hidden" name="f" value={filter} />}
        <label><span className="sr">Search</span><input type="search" name="q" defaultValue={q} placeholder="Search by workspace name or member email" /></label>
        <button className="btn outline">Search</button>
      </form>
      <section className="panel flush">
        {rows.length === 0 ? <div className="empty"><h2>No workspaces match</h2></div> : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Workspaces"><table className="records">
            <thead><tr><th>Workspace</th><th>Plan</th><th>Billing</th><th className="n">Members</th><th className="n">Email IDs</th><th className="n">Sent 30d</th><th className="n">Bounced</th><th>Created</th></tr></thead>
            <tbody>{rows.map((w) => (
              <tr key={w.id}>
                <td className="record-name"><Link className="row-link" href={`/admin/workspaces/${w.id}`}><strong>{w.name}</strong><small>{w.owner ?? "No owner"}</small></Link>{w.status === "paused" && <Badge>Paused</Badge>} {w.flagged && <Badge>Needs attention</Badge>}</td>
                <td data-label="Plan">{w.plan[0].toUpperCase() + w.plan.slice(1)}</td>
                <td data-label="Billing">{billingLabel[w.billing_status]}</td>
                <td className="n" data-label="Members">{num(w.members)}</td><td className="n" data-label="Email IDs">{num(w.ids)}</td><td className="n" data-label="Sent 30d">{num(w.sent)}</td><td className="n" data-label="Bounced">{pct(w.bounced, w.sent)}</td>
                <td data-label="Created">{dateOnly(w.created_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {(page > 1 || hasMore) && <div className="table-foot"><span className="fine">Page {page}</span><nav className="row">{page > 1 && <Link className="btn outline small" href={link(page - 1)}>Previous</Link>}{hasMore && <Link className="btn outline small" href={link(page + 1)}>Next</Link>}</nav></div>}
      </section>
    </>
  );
}
