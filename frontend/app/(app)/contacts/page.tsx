import type { Metadata } from "next";
import Link from "next/link";
import { contactTotals, getLists, listContacts } from "@mailvanta/backend/contacts";
import { ContactsNav, Done, formatDate, reasonLabel } from "@/components/contacts/ContactsNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Icon } from "@/components/Icon";
import { Badge, EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { deleteContacts } from "@/lib/contacts/actions";

export const metadata: Metadata = { title: "Contacts" };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function Contacts({ searchParams }: PageProps<"/contacts">) {
  const { workspace } = await requireUser();
  const sp = await searchParams;
  const q = one(sp.q)?.slice(0, 100) ?? "", listId = one(sp.list) ?? "", page = Number(one(sp.page)) || 1;
  const [result, lists, totals] = await Promise.all([listContacts(workspace.id, { q, listId, page }), getLists(workspace.id), contactTotals(workspace.id)]);
  const link = (p: number) => `/contacts?${new URLSearchParams({ ...(q && { q }), ...(listId && { list: listId }), page: String(p) })}`;
  const filtered = Boolean(q || listId);

  return (
    <>
      <PageHead art="people" title="Contacts" text={`${totals.contacts.toLocaleString("en-US")} contacts in ${workspace.name}.`} action={totals.contacts > 0 && <div className="row">
        <Link className="btn outline" href="/contacts/import"><Icon name="upload" size={18} />Import CSV</Link>
        <Link className="btn" href="/contacts/new"><Icon name="plus" />Add contact</Link>
      </div>} />
      <ContactsNav current="/contacts" />
      <Done text={sp.done} />
      {totals.contacts === 0 ? (
        <section className="panel empty">
          <EmptyArt name="contacts" />
          <h2>No contacts yet</h2>
          <p>Import a CSV file from Excel, Google Sheets or your CRM, or add people one at a time.</p>
          <div className="row"><Link className="btn" href="/contacts/import"><Icon name="upload" size={18} />Import CSV</Link><Link className="btn outline" href="/contacts/new"><Icon name="plus" size={18} />Add contact</Link></div>
        </section>
      ) : (
        <>
          <form className="toolbar" role="search">
            <label><span className="sr">Search contacts</span><input type="search" name="q" defaultValue={q} placeholder="Search by name, email or company" /></label>
            <label><span className="sr">List</span><select name="list" defaultValue={listId}><option value="">All lists</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            <button className="btn outline">Search</button>
            {filtered && <Link className="link" href="/contacts">Clear</Link>}
          </form>
          <section className="panel flush">
            {result.rows.length === 0 ? <div className="empty"><h2>No contacts match</h2><p>Try another search or list.</p></div> : (
              <form action={deleteContacts}>
                <div className="table-wrap" tabIndex={0} role="region" aria-label="Contacts"><table className="records">
                  <thead><tr><th className="pick"><span className="sr">Select</span></th><th>Contact</th><th>Company</th><th>Consent</th><th>Status</th><th>Added</th></tr></thead>
                  <tbody>{result.rows.map((c) => {
                    const name = [c.firstName, c.lastName].filter(Boolean).join(" ");
                    return (
                      <tr key={c.id}>
                        <td className="pick"><input type="checkbox" name="ids" value={c.id} aria-label={`Select ${c.email}`} /></td>
                        <td className="record-name"><Link className="row-link" href={`/contacts/${c.id}`}><strong>{name || c.email}</strong>{name && <small>{c.email}</small>}</Link></td>
                        <td data-label="Company">{c.company || "–"}</td>
                        <td data-label="Consent">{c.consentSource}</td>
                        <td data-label="Status"><Badge>{c.suppressed ? reasonLabel(c.suppressed) : "Subscribed"}</Badge></td>
                        <td data-label="Added">{formatDate(c.createdAt)}</td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
                <div className="table-foot">
                  <ConfirmButton className="btn outline danger small" message="Delete the selected contacts? This can’t be undone.">Delete selected</ConfirmButton>
                  <span className="fine">{result.total.toLocaleString("en-US")} {filtered ? "matching" : "contacts"} · page {result.page} of {result.pages}</span>
                  <nav className="row" aria-label="Pages">
                    {result.page > 1 && <Link className="btn outline small" href={link(result.page - 1)}>Previous</Link>}
                    {result.page < result.pages && <Link className="btn outline small" href={link(result.page + 1)}>Next</Link>}
                  </nav>
                </div>
              </form>
            )}
          </section>
        </>
      )}
    </>
  );
}
