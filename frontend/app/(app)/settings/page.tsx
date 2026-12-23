import type { Metadata } from "next";
import { getSettings } from "@mailvanta/backend/campaigns";
import { SettingsForm } from "@/components/SettingsForm";
import { PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Settings" };

export default async function Settings() {
  const user = await requireUser();
  const settings = await getSettings(user.workspace.id);
  return (
    <div className="narrow">
      <PageHead art="privacy" title="Settings" text="Details about your workspace." />
      <SettingsForm settings={settings} canEdit={user.role !== "member"} />
    </div>
  );
}
