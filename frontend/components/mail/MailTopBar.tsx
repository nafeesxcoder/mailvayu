"use client";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { startNavigating } from "./NavProgress";

/**
 * The mail app's top bar: back to the dashboard, and the mailbox switch: All inboxes or one email ID.
 * Sent, Spam and the lead labels are on the left side, so they aren't repeated here.
 */
export function MailTopBar({ accounts, name }: { accounts: { id: string; email: string }[]; name: string }) {
  const router = useRouter();
  const { account } = useParams<{ account?: string }>();
  const path = usePathname();
  // Sent is part of All inboxes. The Mailboxes page is itself where a mailbox is chosen.
  const current = account && accounts.some((a) => a.id === account) ? account
    : path.startsWith("/inbox") || path.startsWith("/sent") ? "all" : "";
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (
    <header className="mail-top">
      <Link className="mail-exit" href="/dashboard" aria-label="Back to dashboard" title="Back to the MailVayu dashboard"><Icon name="back" size={18} /><span>Back to dashboard</span></Link>
      <Link className="mail-brand" href="/mail" aria-label="Mailboxes"><Logo variant="sidebar" height={26} /></Link>
      <label className="mail-switch">
        <span className="sr">Open mailbox</span>
        <Icon name="mailbox" size={18} />
        <select value={current} onChange={(e) => { const v = e.target.value; if (v) { startNavigating(); router.push(v === "all" ? "/inbox" : `/mail/${v}`); } }}>
          {!current && <option value="" disabled hidden>Choose a mailbox</option>}
          <option value="all">All inboxes</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
        </select>
      </label>
      <span className="avatar mail-me" title={name} aria-hidden="true">{initials}</span>
    </header>
  );
}
