import type { Metadata } from "next";
import { listAccounts } from "@mailvanta/backend/accounts";
import { getSettings } from "@mailvanta/backend/campaigns";
import { getLists } from "@mailvanta/backend/contacts";
import { Builder } from "@/components/Builder";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "New campaign" };

export default async function NewCampaign() {
  const user = await requireUser();
  const [accounts, lists, settings] = await Promise.all([listAccounts(user.workspace.id), getLists(user.workspace.id), getSettings(user.workspace.id)]);
  return (
    <Builder id={null} initial={null} status="draft" me={user.email} postalAddress={settings.postalAddress}
      senders={accounts.filter((a) => a.status === "active").map((a) => ({ id: a.id, email: a.email, dailyLimit: a.dailyLimit }))}
      lists={lists.map((l) => ({ id: l.id, name: l.name, size: l.size }))} />
  );
}
