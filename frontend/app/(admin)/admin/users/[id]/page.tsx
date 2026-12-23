import { HeroStamp } from "@/components/HeroStamp";
import Link from "next/link";
import { notFound } from "next/navigation";
import { userDetail } from "@mailvanta/backend/admin";
import { billingLabel, dateOnly, dateTime } from "@/components/admin/AdminNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { Badge, num } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { addNote, blockUser, confirmUserEmail, deleteUser, giveFreePlan, logoutUser, makeAdmin, removeFreePlan, sendReset } from "@/lib/admin/actions";

export const generateMetadata = () => adminTitle("User · Admin");

/** Everything about one person, and every action support may need to take for them. */
export default async function AdminUser({ params, searchParams }: PageProps<"/admin/users/[id]">) {
  const viewer = await requirePlatformAdmin();
  const [{ id }, { done }] = await Promise.all([params, searchParams]);
  const d = await userDetail(viewer, id);
  if (!d) notFound();
  const { user: u } = d;
  const back = `/admin/users/${u.id}`;
  const me = u.id === viewer.id;
  const hidden = <><input type="hidden" name="id" value={u.id} /><input type="hidden" name="back" value={back} /></>;
  return (
    <>
      <header className="page-head"><div><HeroStamp art="people" /><Link className="link back" href="/admin/users"><Icon name="back" size={16} />Users</Link><h1>{u.name}</h1>
        <p><span className="fine">{u.email}</span> {u.disabledAt ? <Badge>Blocked</Badge> : u.confirmed ? <Badge>Active</Badge> : <Badge>Unconfirmed</Badge>} {u.isPlatformAdmin && <Badge>Admin</Badge>}</p></div></header>
      <Done text={done} />

      <div className="cols">
        <section className="panel">
          <h2>Account</h2>
          <dl className="review">
            <div><dt>Joined</dt><dd>{dateTime(u.createdAt)}</dd></div>
            <div><dt>Email confirmed</dt><dd>{u.confirmed ? dateTime(u.confirmed) : "Not yet"}</dd></div>
            <div><dt>Last login</dt><dd>{dateTime(u.lastLoginAt)}</dd></div>
            <div><dt>Logged in now</dt><dd>{d.sessions.n ? `Yes, until ${dateOnly(d.sessions.until)}` : "No"}</dd></div>
            {u.disabledAt && <div><dt>Blocked since</dt><dd>{dateTime(u.disabledAt)}</dd></div>}
          </dl>
        </section>
        <section className="panel admin-actions">
          <h2>Help this person</h2>
          <div className="row">
            <form action={sendReset}>{hidden}<button className="btn outline small">Email a password reset code</button></form>
            {!u.confirmed && <form action={confirmUserEmail}>{hidden}<button className="btn outline small">Confirm their email</button></form>}
            {d.sessions.n > 0 && <form action={logoutUser}>{hidden}<button className="btn outline small">Log out everywhere</button></form>}
          </div>
          {!me && <div className="row">
            <form action={blockUser}>{hidden}<input type="hidden" name="blocked" value={u.disabledAt ? "false" : "true"} />
              {u.disabledAt ? <button className="btn outline small">Unblock</button> : <ConfirmButton className="btn outline danger small" message={`Block ${u.email}? They are logged out and can’t log in.`}>Block</ConfirmButton>}</form>
            <form action={makeAdmin}>{hidden}<input type="hidden" name="admin" value={u.isPlatformAdmin ? "false" : "true"} />
              {u.isPlatformAdmin ? <ConfirmButton className="btn outline small" message={`Remove admin access from ${u.email}?`}>Remove admin</ConfirmButton>
                : u.confirmed && <ConfirmButton className="btn outline small" message={`Give ${u.email} full admin access to every workspace?`}>Make admin</ConfirmButton>}</form>
          </div>}
        </section>
      </div>

      <section className="panel admin-actions">
        <h2>Free plan</h2>
        <p className="fine">Give this person a paid plan for free, for family, friends or partners. It is never billed and has no end date.</p>
        {d.memberships.filter((w) => w.role === "owner").map((w) => (
          <div className="row" key={w.id}>
            <form action={giveFreePlan} className="inline-form">
              <input type="hidden" name="workspaceId" value={w.id} /><input type="hidden" name="back" value={back} />
              <label>{w.name}<select name="plan" defaultValue={w.plan === "trial" ? "max" : w.plan === "business" ? "max" : w.plan}><option value="starter">Starter</option><option value="growth">Growth</option><option value="pro">Pro</option><option value="max">Max</option></select></label>
              <button className="btn small">{w.billing === "manual" ? "Change free plan" : "Give free plan"}</button>
            </form>
            {w.billing === "manual" && <>
              <Badge>{`Free ${w.plan[0].toUpperCase() + w.plan.slice(1)}`}</Badge>
              <form action={removeFreePlan}><input type="hidden" name="workspaceId" value={w.id} /><input type="hidden" name="back" value={back} />
                <ConfirmButton className="btn outline danger small" message={`Remove the free plan from ${w.name}?`}>Remove free plan</ConfirmButton></form>
            </>}
          </div>
        ))}
        {!d.memberships.some((w) => w.role === "owner") && <p className="fine">They don’t own a workspace. Give the free plan to the owner of their workspace instead.</p>}
      </section>

      <section className="panel flush"><h2>Workspaces</h2>
        <div className="table-wrap"><table className="records">
          <thead><tr><th>Workspace</th><th>Role</th><th>Plan</th><th>Billing</th><th className="n">Members</th><th className="n">Email IDs</th><th className="n">Sent 30d</th></tr></thead>
          <tbody>{d.memberships.map((w) => (
            <tr key={w.id}>
              <td className="record-name"><Link className="row-link" href={`/admin/workspaces/${w.id}`}><strong>{w.name}</strong></Link>{w.status === "paused" && <Badge>Paused</Badge>}</td>
              <td data-label="Role">{w.role}</td><td data-label="Plan">{w.plan[0].toUpperCase() + w.plan.slice(1)}</td><td data-label="Billing">{billingLabel[w.billing]}</td>
              <td className="n" data-label="Members">{num(w.members)}</td><td className="n" data-label="Email IDs">{num(w.ids)}</td><td className="n" data-label="Sent 30d">{num(w.sent)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>

      <div className="cols">
        <section className="panel admin-actions">
          <h2>Notes</h2>
          <form action={addNote} className="stack"><input type="hidden" name="targetType" value="user" /><input type="hidden" name="targetId" value={u.id} /><input type="hidden" name="back" value={back} />
            <textarea name="note" rows={3} maxLength={2000} required placeholder="Only platform admins see notes." /><button className="btn outline small">Add note</button></form>
          {d.notes.length ? <ul className="mini">{d.notes.map((n) => <li key={n.id}><span>{n.note}</span><small className="fine">{n.authorEmail} · {dateTime(n.createdAt)}</small></li>)}</ul> : <p className="fine">No notes yet.</p>}
        </section>
        <section className="panel flush"><h2>Admin history</h2>
          {d.history.length ? <div className="table-wrap"><table className="compact records"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>{d.history.map((h) => <tr key={h.id}><td>{dateTime(h.createdAt)}</td><td>{h.actorEmail}</td><td>{h.action}</td></tr>)}</tbody></table></div>
            : <p className="fine pad">No admin changes yet.</p>}
        </section>
      </div>

      {!me && <section className="panel danger-zone">
        <h2>Delete this user</h2>
        <form action={deleteUser} className="inline-form">{hidden}
          <label>Type <b>{u.email}</b> to confirm<input name="confirm" autoComplete="off" required /></label>
          <ConfirmButton message={`Delete ${u.email}? Workspaces only they use are deleted with them. This can’t be undone.`}>Delete for good</ConfirmButton>
        </form>
        <p className="fine">If they own a workspace that others use, transfer it to someone else first from the workspace page.</p>
      </section>}
    </>
  );
}
