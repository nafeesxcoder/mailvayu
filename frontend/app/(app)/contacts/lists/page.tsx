import type { Metadata } from "next";
import Link from "next/link";
import { getLists } from "@mailvanta/backend/contacts";
import { ContactsNav, Done, formatDate } from "@/components/contacts/ContactsNav";
import { ConfirmButton, NewListForm, RenameListForm } from "@/components/contacts/forms";
import { EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { deleteList } from "@/lib/contacts/actions";

export const metadata: Metadata = { title: "Lists" };

export default async function Lists({ searchParams }: PageProps<"/contacts/lists">) {
  const { workspace } = await requireUser();
  const [lists, { done }] = await Promise.all([getLists(workspace.id), searchParams]);
  return (
    <>
      <PageHead art="people" title="Contacts" text="Group contacts into lists, then send a campaign to a list." />
      <ContactsNav current="/contacts/lists" />
      <Done text={done} />
      <section className="panel"><NewListForm /></section>
      <section className="panel flush">
        {lists.length === 0 ? <div className="empty"><EmptyArt name="contacts" /><h2>No lists yet</h2><p>Create one above, or name a new list when you import a CSV file.</p></div> : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Lists"><table className="records">
            <thead><tr><th>List</th><th className="n">Contacts</th><th>Created</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{lists.map((l) => (
              <tr key={l.id}>
                <td className="record-name"><Link className="row-link" href={`/contacts?list=${l.id}`}><strong>{l.name}</strong></Link></td>
                <td className="n" data-label="Contacts">{l.size.toLocaleString("en-US")}</td>
                <td data-label="Created">{formatDate(l.createdAt)}</td>
                <td className="record-actions"><div className="row end"><RenameListForm list={l} /><form action={deleteList}><input type="hidden" name="id" value={l.id} /><ConfirmButton className="btn outline danger small" message={`Delete the list “${l.name}”? Its contacts stay in Contacts.`}>Delete</ConfirmButton></form></div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
