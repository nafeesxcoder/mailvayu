import type { Metadata } from "next";
import Link from "next/link";
import { contactTotals, getLists, listContacts } from "@mailvanta/backend/contacts";
import { ContactsNav, Done, formatDate, reasonLabel } from "@/components/contacts/ContactsNav";
import { PickBar, PickForm } from "@/components/contacts/PickContacts";
import { Icon } from "@/components/Icon";
import { Badge, EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import "./contacts.css";

export const metadata: Metadata = { title: "Contacts" };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function Contacts({ searchParams }: PageProps<"/contacts">) {
  const { workspace } = await requireUser();
  const sp = await searchParams;
  const q = one(sp.q)?.slice(0, 100) ?? "", listId = one(sp.list) ?? "", page = Number(one(sp.page)) || 1;
  const [result, lists, totals] = await Promise.all([listContacts(workspace.id, { q, listId, page }), getLists(workspace.id), contactTotals(workspace.id)]);
  const link = (p: number) => `/contacts?${new URLSearchParams({ ...(q && { q }), ...(listId && { list: listId }), page: String(p) })}`;
  const filtered = Boolean(q || listId);
  // Most people only have email addresses, so the Company column shows only when someone on the page has one.
  const withCompany = result.rows.some((c) => c.company);

  return (
    <>
      <PageHead title="Contacts" text={`${totals.contacts.toLocaleString("en-US")} ${totals.contacts === 1 ? "contact" : "contacts"} in ${workspace.name}.`} action={totals.contacts > 0 && <div className="row">
        <Link className="btn outline" href="/contacts/import"><Icon name="upload" size={18} />Import CSV</Link>
        <Link className="btn" href="/contacts/new"><Icon name="plus" />Add contacts</Link>
      </div>} />
      <ContactsNav current="/contacts" />
      <Done text={sp.done} />
      {totals.contacts === 0 ? (
        <section className="panel empty">
          <EmptyArt name="contacts" />
          <h2>No contacts yet</h2>
          <p>Import a CSV file from Excel or Google Sheets, or type or paste email addresses. Only the email is needed.</p>
          <div className="row"><Link className="btn" href="/contacts/import"><Icon name="upload" size={18} />Import CSV</Link><Link className="btn outline" href="/contacts/new"><Icon name="plus" size={18} />Add contacts</Link></div>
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
              // A new page, search or total starts the selection again.
              <PickForm key={`${q}|${listId}|${result.page}|${result.total}`} total={result.total} q={q} listId={listId}>
                <PickBar />
                <div className="table-wrap" tabIndex={0} role="region" aria-label="Contacts"><table className="records">
                  <thead><tr><th className="pick"><span className="sr">Select</span></th><th>Contact</th>{withCompany && <th>Company</th>}<th>Status</th><th>Added</th></tr></thead>
                  <tbody>{result.rows.map((c) => {
                    const name = [c.firstName, c.lastName].filter(Boolean).join(" ");
                    return (
                      <tr key={c.id} className={c.queued ? "is-emailed" : undefined}>
                        <td className="pick"><input type="checkbox" name="ids" value={c.id} aria-label={`Select ${c.email}`} /></td>
                        <td className="record-name"><Link className="row-link" href={`/contacts/${c.id}`}><strong>{name || c.email}</strong>{name && <small>{c.email}</small>}</Link></td>
                        {withCompany && <td data-label="Company">{c.company || "–"}</td>}
                        <td data-label="Status"><Badge>{c.suppressed ? reasonLabel(c.suppressed) : c.emailedAt ? "Emailed" : c.queued ? "In the queue" : "Not emailed yet"}</Badge>{c.emailedAt && <small className="emailed-on">{formatDate(c.emailedAt)}</small>}</td>
                        <td data-label="Added">{formatDate(c.createdAt)}</td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
                <div className="table-foot contact-actions">
                  <span className="fine">{result.total.toLocaleString("en-US")} {filtered ? "matching" : result.total === 1 ? "contact" : "contacts"}{result.pages > 1 && <> · page {result.page} of {result.pages}</>}</span>
                  <nav className="row" aria-label="Pages">
                    {result.page > 1 && <Link className="btn outline small" href={link(result.page - 1)}>Previous</Link>}
                    {result.page < result.pages && <Link className="btn outline small" href={link(result.page + 1)}>Next</Link>}
                  </nav>
                </div>
              </PickForm>
            )}
          </section>
        </>
      )}
    </>
  );
}
