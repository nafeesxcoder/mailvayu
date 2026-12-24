import type { Metadata } from "next";
import { DEFAULT_LIST, getLists } from "@mailvanta/backend/contacts";
import { AddContactsForm } from "@/components/contacts/forms";
import { PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Add contacts" };

export default async function NewContact() {
  const { workspace } = await requireUser();
  const lists = await getLists(workspace.id);
  // The newest list is the likeliest one to add people to.
  const newest = lists.reduce<(typeof lists)[number] | undefined>((a, l) => (!a || l.createdAt > a.createdAt ? l : a), undefined);
  return (
    <div className="narrow">
      <PageHead back={{ href: "/contacts", label: "Contacts" }} title="Add contacts" text="Only the email address is needed. Type one, or paste many at once." />
      <AddContactsForm lists={lists.map(({ id, name }) => ({ id, name }))} defaultListId={newest?.id ?? ""} defaultListName={DEFAULT_LIST} />
    </div>
  );
}
