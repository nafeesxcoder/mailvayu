import { HeroStamp } from "@/components/HeroStamp";
import type { Metadata } from "next";
import Link from "next/link";
import { getLists } from "@mailvanta/backend/contacts";
import { ContactForm } from "@/components/contacts/forms";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Add contact" };

export default async function NewContact() {
  const { workspace } = await requireUser();
  const lists = await getLists(workspace.id);
  return (
    <div className="narrow">
      <header className="page-head"><div><HeroStamp art="people" /><Link className="link back" href="/contacts"><Icon name="back" size={16} />Contacts</Link><h1>Add contact</h1></div></header>
      <ContactForm lists={lists} />
    </div>
  );
}
