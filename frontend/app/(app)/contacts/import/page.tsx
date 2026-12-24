import type { Metadata } from "next";
import { getLists } from "@mailvanta/backend/contacts";
import { ImportForm } from "@/components/contacts/forms";
import { PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Import contacts" };

export default async function Import() {
  const { workspace } = await requireUser();
  const lists = await getLists(workspace.id);
  return (
    <div className="narrow">
      <PageHead back={{ href: "/contacts", label: "Contacts" }} title="Import contacts"
        text="Upload a CSV file to add people to a list. You can review skipped rows after import." />
      <ImportForm lists={lists} />
    </div>
  );
}
