import { HeroStamp } from "@/components/HeroStamp";
import type { Metadata } from "next";
import Link from "next/link";
import { getLists } from "@mailvanta/backend/contacts";
import { ImportForm } from "@/components/contacts/forms";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Import contacts" };

export default async function Import() {
  const { workspace } = await requireUser();
  const lists = await getLists(workspace.id);
  return (
    <div className="narrow">
      <header className="page-head"><div><HeroStamp art="people" /><Link className="link back" href="/contacts"><Icon name="back" size={16} />Contacts</Link><h1>Import contacts</h1><p>Bring in a CSV file. Repeated and invalid emails are skipped and listed for you.</p></div></header>
      <ImportForm lists={lists} />
    </div>
  );
}
