import Link from "next/link";
import { listAdmins } from "@mailvanta/backend/admin";
import { dateTime } from "@/components/admin/AdminNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, PageHead } from "@/components/ui";
import { addAdmin, makeAdmin } from "@/lib/admin/actions";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";

export const generateMetadata = () => adminTitle("Settings · Admin");
const back = "/admin/settings";

/** Who can open the owner console. */
export default async function Settings({ searchParams }: PageProps<"/admin/settings">) {
  const user = await requirePlatformAdmin();
  const [admins, { done }] = await Promise.all([listAdmins(user), searchParams]);
  return (
    <>
      <PageHead title="Settings" text="Choose who can open this owner console." />
      <Done text={done} />
      <section className="panel admin-actions">
        <h2>Add an admin</h2>
        <form action={addAdmin} className="inline-form">
          <input type="hidden" name="back" value={back} />
          <label>Their email<input name="email" type="email" required autoComplete="off" /></label>
          <ConfirmButton className="btn small" message="Give this person full admin access to every workspace, user and payment?">Make admin</ConfirmButton>
        </form>
        <p className="fine">Admins can see and change every workspace, user and payment. They need a confirmed MailVayu account first.</p>
      </section>
      <section className="panel flush"><h2>Admins</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Admins"><table className="records">
          <thead><tr><th>Admin</th><th>Last login</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{admins.map((a) => (
            <tr key={a.id}>
              <td className="record-name"><Link className="row-link" href={`/admin/users/${a.id}`}><strong>{a.name}</strong><small>{a.email}</small></Link></td>
              <td data-label="Last login">{dateTime(a.lastLoginAt)}</td>
              <td className="record-actions"><div className="row end">{a.id === user.id ? <Badge>You</Badge> : (
                <form action={makeAdmin}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="admin" value="false" />
                  <ConfirmButton className="btn outline small" message={`Remove admin access from ${a.email}?`}>Remove admin</ConfirmButton></form>
              )}</div></td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
    </>
  );
}
