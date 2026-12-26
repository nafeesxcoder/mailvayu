import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listAccounts } from "@mailvanta/backend/accounts";
import { canSend } from "@mailvanta/backend/billing";
import { MailTopBar } from "@/components/mail/MailTopBar";
import { NavProgress } from "@/components/mail/NavProgress";
import { requireUser } from "@/lib/auth/session";
import "../(app)/workspace.css";
import "./mail.css";

/**
 * The mail app: every email ID's mailbox, All inboxes and Sent, full screen like Gmail. The workspace menu is
 * replaced by a top bar with a way back to the dashboard and a switch between email IDs.
 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function MailLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [accounts, live] = await Promise.all([listAccounts(user.workspace.id), canSend(user.workspace.id).catch(() => true)]);
  return (
    <div className="mail-app">
      <Suspense fallback={null}><NavProgress /></Suspense>
      <MailTopBar name={user.name} accounts={accounts.filter((a) => a.imapHost).map((a) => ({ id: a.id, email: a.email }))} />
      <div className="mail-body">
        {user.workspace.status === "paused" && <p className="notice bad banner" role="alert">MailVayu has paused this workspace, so nothing is being sent. {user.workspace.pausedReason} Contact support to resolve it.</p>}
        {!live && user.workspace.status !== "paused" && <p className="notice banner billing-banner">{user.workspace.billingStatus === "past_due" ? "Your last payment didn’t go through, so sending is stopped." : "Start your 7-day trial for ₹1 to connect email IDs and send campaigns."} <Link href="/billing">Open Plan & billing</Link></p>}
        {children}
      </div>
    </div>
  );
}
