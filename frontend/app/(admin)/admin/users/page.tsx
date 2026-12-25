import Link from "next/link";
import { listUsers } from "@mailvanta/backend/admin";
import { dateOnly, dateTime } from "@/components/admin/AdminNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, PageHead } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { blockUser, giveFreePlan, removeFreePlan } from "@/lib/admin/actions";

export const generateMetadata = () => adminTitle("Users · Admin");
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const planName = (p: string | null) => (p === "business" || !p ? "Max" : p[0].toUpperCase() + p.slice(1));

export default async function Users({ searchParams }: PageProps<"/admin/users">) {
  const user = await requirePlatformAdmin();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100), page = Number(one(sp.page)) || 1, filter = one(sp.f);
  const { rows, hasMore } = await listUsers(user, { q, page, filter });
  const back = `/admin/users?${new URLSearchParams({ ...(q && { q }), page: String(page) })}`;
  return (
    <>
      <PageHead title="Users" text="Find an account and manage access to MailVayu." />
      <Done text={sp.done} />
      <div className="between">
        <nav className="chips" aria-label="Filter">{([["", "All"], ["new", "New this week"], ["unconfirmed", "Unconfirmed"], ["blocked", "Blocked"], ["admins", "Admins"]] as const).map(([f, label]) => <Link key={f} href={`/admin/users${f ? `?f=${f}` : ""}`} aria-current={f === filter ? "page" : undefined}>{label}</Link>)}</nav>
        <a className="btn outline small" href={`/api/admin/users.csv?${new URLSearchParams({ ...(q && { q }), ...(filter && { f: filter }) })}`} download>Export CSV</a>
      </div>
      <form className="toolbar" role="search">
        {filter && <input type="hidden" name="f" value={filter} />}
        <label><span className="sr">Search</span><input type="search" name="q" defaultValue={q} placeholder="Search by name or email" /></label>
        <button className="btn outline">Search</button>
      </form>
      <section className="panel flush">
        {rows.length === 0 ? <div className="empty"><h2>No users match</h2></div> : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Users"><table className="records">
            <thead><tr><th>User</th><th>Workspace</th><th>Status</th><th>Joined</th><th>Last login</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{rows.map((u) => (
              <tr key={u.id}>
                <td className="record-name"><Link className="row-link" href={`/admin/users/${u.id}`}><strong>{u.name}</strong><small>{u.email}</small></Link></td>
                <td data-label="Workspace">{u.workspaceId ? <Link className="link" href={`/admin/workspaces/${u.workspaceId}`}>{u.workspace}</Link> : "–"}</td>
                <td data-label="Status"><div className="row">{u.disabledAt ? <Badge>Blocked</Badge> : u.confirmed ? <Badge>Active</Badge> : <Badge>Unconfirmed</Badge>}{u.isPlatformAdmin && <Badge>Admin</Badge>}</div></td>
                <td data-label="Joined">{dateOnly(u.createdAt)}</td>
                <td data-label="Last login">{dateTime(u.lastSeen)}</td>
                <td className="record-actions"><div className="row end">
                  {/* A free plan goes to the workspace they own: for family, friends or partners. */}
                  {u.ownedId && (u.ownedBilling === "manual"
                    ? <form action={removeFreePlan}><input type="hidden" name="workspaceId" value={u.ownedId} /><input type="hidden" name="back" value={back} />
                      <ConfirmButton className="btn outline small" message={`Remove the free ${planName(u.ownedPlan)} plan from ${u.email}? They will need to pay to send again.`}>{`Remove free ${planName(u.ownedPlan)}`}</ConfirmButton></form>
                    : <form action={giveFreePlan} className="row"><input type="hidden" name="workspaceId" value={u.ownedId} /><input type="hidden" name="back" value={back} />
                      <select name="plan" defaultValue="max" aria-label={`Free plan for ${u.email}`}><option value="starter">Starter</option><option value="growth">Growth</option><option value="pro">Pro</option><option value="max">Max</option></select>
                      <button className="btn outline small">Give free</button></form>)}
                  {u.id !== user.id && <form action={blockUser}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="blocked" value={u.disabledAt ? "false" : "true"} />
                    {u.disabledAt ? <button className="btn outline small">Unblock</button> : <ConfirmButton className="btn outline danger small" message={`Block ${u.email}? They are logged out and can’t log in.`}>Block</ConfirmButton>}</form>}
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {(page > 1 || hasMore) && <div className="table-foot"><span className="fine">Page {page}</span><nav className="row">{page > 1 && <Link className="btn outline small" href={`/admin/users?${new URLSearchParams({ ...(q && { q }), page: String(page - 1) })}`}>Previous</Link>}{hasMore && <Link className="btn outline small" href={`/admin/users?${new URLSearchParams({ ...(q && { q }), page: String(page + 1) })}`}>Next</Link>}</nav></div>}
      </section>
    </>
  );
}
