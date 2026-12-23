import { HeroStamp } from "@/components/HeroStamp";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getContact, getLists } from "@mailvanta/backend/contacts";
import { reasonLabel } from "@/components/contacts/ContactsNav";
import { ConfirmButton, ContactForm } from "@/components/contacts/forms";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/lib/auth/session";
import { blockContact, deleteContacts, unblockEmail } from "@/lib/contacts/actions";

export const metadata: Metadata = { title: "Contact" };

export default async function EditContact({ params }: PageProps<"/contacts/[id]">) {
  const { workspace } = await requireUser();
  const { id } = await params;
  const [contact, lists] = await Promise.all([getContact(workspace.id, id), getLists(workspace.id)]);
  if (!contact) notFound();
  const canAllow = contact.suppressed === "manual" || contact.suppressed === "bounced";
  const back = `/contacts/${contact.id}`;
  return (
    <div className="narrow">
      <header className="page-head"><div><HeroStamp art="people" /><Link className="link back" href="/contacts"><Icon name="back" size={16} />Contacts</Link><h1>{[contact.firstName, contact.lastName].filter(Boolean).join(" ") || contact.email}</h1></div></header>
      {contact.suppressed && <p className="notice bad">This contact won’t get any emails. Reason: {reasonLabel(contact.suppressed).toLowerCase()}.</p>}
      <ContactForm contact={contact} lists={lists} />
      <section className="panel danger-zone">
        <h2>Stop or remove</h2>
        <div className="row">
          {!contact.suppressed && <form action={blockContact}><input type="hidden" name="email" value={contact.email} /><input type="hidden" name="back" value={back} /><button className="btn outline">Stop emailing this contact</button></form>}
          {canAllow && <form action={unblockEmail}><input type="hidden" name="email" value={contact.email} /><input type="hidden" name="back" value={back} /><button className="btn outline">Allow emails again</button></form>}
          <form action={deleteContacts}><input type="hidden" name="ids" value={contact.id} /><ConfirmButton message="Delete this contact? This can’t be undone.">Delete contact</ConfirmButton></form>
        </div>
        <p className="fine">If someone unsubscribed, deleting them doesn’t remove them from the unsubscribe list, so a new import can’t email them again.</p>
      </section>
    </div>
  );
}
