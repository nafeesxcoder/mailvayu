import type { Metadata } from "next";
import { Builder } from "@/components/Builder";
import { listAccounts } from "@mailvanta/backend/accounts";
import { getLists } from "@mailvanta/backend/contacts";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "New campaign" };

export default async function NewCampaign() {
  const { workspace } = await requireUser();
  const [accounts, lists] = await Promise.all([listAccounts(workspace.id), getLists(workspace.id)]);
  return <Builder senders={accounts.filter((a) => a.status === "active").map((a) => a.email)} lists={lists.map((l) => l.name)} />;
}
