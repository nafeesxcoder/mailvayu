import type { Metadata } from "next";
import { listAccounts } from "@mailvanta/backend/accounts";
import { getSettings } from "@mailvanta/backend/campaigns";
import { SettingsForm } from "@/components/SettingsForm";
import { PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Settings" };

export default async function Settings() {
  const user = await requireUser();
  const [settings, accounts] = await Promise.all([getSettings(user.workspace.id), listAccounts(user.workspace.id)]);
  const sender = accounts.find((a) => a.status === "active");
  return (
    <>
      <PageHead title="Settings" text="Update the name and postal address recipients see." />
      <SettingsForm key={user.workspace.id} settings={settings} sender={sender?.fromName} canEdit={user.role !== "member"} />
    </>
  );
}
