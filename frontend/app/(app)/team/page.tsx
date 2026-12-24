import type { Metadata } from "next";
import { team } from "@mailvanta/backend/team";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done, formatDate } from "@/components/contacts/ContactsNav";
import { InviteForm } from "@/components/TeamForms";
import { Badge, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { changeRole, leaveWorkspace, removeMember, revokeInvite } from "@/lib/team/actions";

export const metadata: Metadata = { title: "Team" };
const roleLabel = { owner: "Owner", admin: "Admin", member: "Member" } as const;

export default async function Team({ searchParams }: PageProps<"/team">) {
  const user = await requireUser();
  const [{ people, pending }, { done }] = await Promise.all([team(user.workspace.id), searchParams]);
  const manager = user.role !== "member";
  return (
    <>
      <PageHead title="Team" text={`Manage access to ${user.workspace.name}.`} />
      <Done text={done} />
      {manager && <section className="panel invite-panel">
        <h2>Invite a teammate</h2>
        <p className="fine">Members can manage contacts, campaigns and mailboxes. Admins can also manage the team, billing and settings.</p>
        <InviteForm canInviteAdmins={user.role === "owner"} />
      </section>}
      <section className="panel flush">
        <h2>Members ({people.length})</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Members"><table className="records">
          <thead><tr><th>Person</th><th>Role</th><th>Joined</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{people.map((p) => (
            <tr key={p.id}>
              <td className="record-name"><strong>{p.name}{p.id === user.id && " (you)"}</strong><small>{p.email}</small></td>
              <td data-label="Role">{user.role === "owner" && p.role !== "owner"
                ? <form action={changeRole} className="row"><input type="hidden" name="userId" value={p.id} /><select name="role" defaultValue={p.role} aria-label={`Role of ${p.email}`}><option value="member">Member</option><option value="admin">Admin</option></select><button className="btn outline small">Save</button></form>
                : <Badge>{roleLabel[p.role]}</Badge>}</td>
              <td data-label="Joined">{formatDate(p.joinedAt)}</td>
              <td className="record-actions">{manager && p.role !== "owner" && p.id !== user.id && (user.role === "owner" || p.role === "member") &&
                <form action={removeMember}><input type="hidden" name="userId" value={p.id} /><ConfirmButton className="btn outline danger small" message={`Remove ${p.email}? They lose access to this workspace at once.`}>Remove</ConfirmButton></form>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
      {pending.length > 0 && (
        <section className="panel flush">
          <h2>Invitations waiting ({pending.length})</h2>
          <div className="table-wrap"><table className="records">
            <thead><tr><th>Email</th><th>Role</th><th>Expires</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{pending.map((i) => (
              <tr key={i.id}><td className="record-name">{i.email}</td><td data-label="Role">{roleLabel[i.role]}</td><td data-label="Expires">{formatDate(i.expiresAt)}</td>
                <td className="record-actions">{manager && <form action={revokeInvite}><input type="hidden" name="id" value={i.id} /><button className="btn outline small">Cancel</button></form>}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {user.role !== "owner" && (
        <section className="panel danger-zone">
          <h2>Leave this workspace</h2>
          <form action={leaveWorkspace}><ConfirmButton message={`Leave ${user.workspace.name}? You’ll need a new invitation to come back.`}>Leave workspace</ConfirmButton></form>
        </section>
      )}
    </>
  );
}
