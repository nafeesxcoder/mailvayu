import type { Metadata } from "next";
import { accountsWithUsage } from "@mailvanta/backend/accounts";
import { getSettings } from "@mailvanta/backend/campaigns";
import { getLists, notEmailedCounts } from "@mailvanta/backend/contacts";
import { Builder } from "@/components/Builder";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Write new email" };

export default async function NewCampaign() {
  const user = await requireUser();
  const [accounts, lists, settings] = await Promise.all([accountsWithUsage(user.workspace.id), getLists(user.workspace.id), getSettings(user.workspace.id)]);
  const fresh = await notEmailedCounts(user.workspace.id);
  return (
    <Builder id={null} initial={null} status="draft" postalAddress={settings.postalAddress}
      senders={accounts.map((a) => ({ id: a.id, email: a.email, dailyLimit: a.todayLimit, used: Number(a.used), problem: a.status === "active" ? null : a.status === "paused" ? "Paused" : a.lastError ?? "Needs attention" }))}
      lists={lists.map((l) => ({ id: l.id, name: l.name, size: l.size, fresh: fresh[l.id] ?? 0 }))} />
  );
}
