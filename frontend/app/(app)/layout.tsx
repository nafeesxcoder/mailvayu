import type { Metadata } from "next";
import { Sidebar } from "@/components/Sidebar";
import { canSend } from "@mailvanta/backend/billing";
import { unreadCount } from "@mailvanta/backend/inbox";
import { myWorkspaces } from "@mailvanta/backend/team";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import "./workspace.css";
import "./navigation.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [unread, live, workspaces] = await Promise.all([unreadCount(user.workspace.id).catch(() => 0), canSend(user.workspace.id).catch(() => true), myWorkspaces(user.id).catch(() => [])]);
  return (
    <div className="shell workspace-shell">
      <a className="skip-workspace" href="#workspace-content">Skip to content</a>
      <Sidebar name={user.name} role={user.role} workspace={user.workspace.name} isAdmin={user.isPlatformAdmin} unread={unread} workspaces={workspaces} workspaceId={user.workspace.id} />
      <main className="content" id="workspace-content">
        {user.workspace.status === "paused" && <p className="notice bad banner" role="alert">MailVayu has paused this workspace, so nothing is being sent. {user.workspace.pausedReason} Contact support to resolve it.</p>}
        {!live && user.workspace.status !== "paused" && <p className="notice banner billing-banner">{user.workspace.billingStatus === "past_due" ? "Your last payment didn’t go through, so sending is stopped." : "Start your 7-day trial for ₹1 to connect email IDs and send campaigns."} <Link href="/billing">Open Plan & billing</Link></p>}
        {children}
      </main>
    </div>
  );
}
