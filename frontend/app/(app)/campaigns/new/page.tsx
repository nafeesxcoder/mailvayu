import type { Metadata } from "next";
import { accountsWithUsage } from "@mailvanta/backend/accounts";
import { getSettings } from "@mailvanta/backend/campaigns";
import { Builder } from "@/components/Builder";
import { systemSettings } from "@mailvanta/backend/system";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Write new email" };

export default async function NewCampaign() {
  const user = await requireUser();
  const [accounts, settings] = await Promise.all([accountsWithUsage(user.workspace.id), getSettings(user.workspace.id)]);
  return (
    <Builder id={null} initial={null} status="draft" postalAddress={settings.postalAddress} maxPaste={(await systemSettings()).maxPaste}
      senders={accounts.map((a) => ({ id: a.id, email: a.email, dailyLimit: a.todayLimit, used: Number(a.used), problem: a.status === "active" ? null : a.status === "paused" ? "Paused" : a.lastError ?? "Needs attention" }))} />
  );
}
