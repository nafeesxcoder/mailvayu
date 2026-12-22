import Link from "next/link";
import { listUsers } from "@mailvanta/backend/admin";
import { AdminNav, dateOnly, dateTime } from "@/components/admin/AdminNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, PageHead } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { blockUser, makeAdmin } from "@/lib/admin/actions";

export const generateMetadata = () => adminTitle("Users · Admin");
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function Users({ searchParams }: PageProps<"/admin/users">) {
  const user = await requirePlatformAdmin();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100), page = Number(one(sp.page)) || 1, filter = one(sp.f);
  const { rows, hasMore } = await listUsers(user, { q, page, filter });
  const back = `/admin/users?${new URLSearchParams({ ...(q && { q }), page: String(page) })}`;
  return (
    <>
      <PageHead title="Admin" text="Everyone with a MailVanta account." />
      <AdminNav current="/admin/users" />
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
                <td className="record-actions">{u.id !== user.id && <div className="row end">
                  <form action={makeAdmin}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="admin" value={u.isPlatformAdmin ? "false" : "true"} />
                    {u.isPlatformAdmin ? <ConfirmButton className="btn outline small" message={`Remove admin access from ${u.email}?`}>Remove admin</ConfirmButton> : u.confirmed && <ConfirmButton className="btn outline small" message={`Give ${u.email} full admin access to every workspace?`}>Make admin</ConfirmButton>}</form>
                  <form action={blockUser}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="blocked" value={u.disabledAt ? "false" : "true"} />
                    {u.disabledAt ? <button className="btn outline small">Unblock</button> : <ConfirmButton className="btn outline danger small" message={`Block ${u.email}? They are logged out and can’t log in.`}>Block</ConfirmButton>}</form>
                </div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {(page > 1 || hasMore) && <div className="table-foot"><span className="fine">Page {page}</span><nav className="row">{page > 1 && <Link className="btn outline small" href={`/admin/users?${new URLSearchParams({ ...(q && { q }), page: String(page - 1) })}`}>Previous</Link>}{hasMore && <Link className="btn outline small" href={`/admin/users?${new URLSearchParams({ ...(q && { q }), page: String(page + 1) })}`}>Next</Link>}</nav></div>}
      </section>
    </>
  );
}
