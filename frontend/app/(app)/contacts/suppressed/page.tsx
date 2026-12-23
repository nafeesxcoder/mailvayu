import type { Metadata } from "next";
import Link from "next/link";
import { getSuppressions } from "@mailvanta/backend/contacts";
import { ContactsNav, formatDate, reasonLabel } from "@/components/contacts/ContactsNav";
import { BlockForm } from "@/components/contacts/forms";
import { Badge, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { unblockEmail } from "@/lib/contacts/actions";

export const metadata: Metadata = { title: "Unsubscribed" };

export default async function Suppressed({ searchParams }: PageProps<"/contacts/suppressed">) {
  const { workspace } = await requireUser();
  const q = (await searchParams).q;
  const search = typeof q === "string" ? q.slice(0, 100) : "";
  const rows = await getSuppressions(workspace.id, search);
  return (
    <>
      <PageHead art="people" title="Contacts" text="These addresses never get campaigns from this workspace, even if they’re imported again." />
      <ContactsNav current="/contacts/suppressed" />
      <section className="panel"><BlockForm /></section>
      <form className="toolbar" role="search">
        <label><span className="sr">Search</span><input type="search" name="q" defaultValue={search} placeholder="Search by email" /></label>
        <button className="btn outline">Search</button>{search && <Link className="link" href="/contacts/suppressed">Clear</Link>}
      </form>
      <section className="panel flush">
        {rows.length === 0 ? (
          <div className="empty"><h2>{search ? "No addresses match" : "Nobody has unsubscribed"}</h2>
            <p>{search ? "Try another search." : "People who unsubscribe, bounce or mark your email as spam are added here automatically once sending starts."}</p></div>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Unsubscribed addresses"><table className="records">
            <thead><tr><th>Email</th><th>Reason</th><th>Since</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.email}>
                <td className="record-name">{r.email}</td><td data-label="Reason"><Badge>{reasonLabel(r.reason)}</Badge></td><td data-label="Since">{formatDate(r.createdAt)}</td>
                <td className="record-actions">{r.reason === "manual" || r.reason === "bounced"
                  ? <form action={unblockEmail} className="row end"><input type="hidden" name="email" value={r.email} /><button className="btn outline small">Allow again</button></form>
                  : <span className="fine">They asked to stop</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {rows.length === 500 && <p className="fine pad">Showing the newest 500. Search to find others.</p>}
      </section>
    </>
  );
}
