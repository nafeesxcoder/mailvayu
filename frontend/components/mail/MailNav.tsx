import Link from "next/link";
import type { View } from "@mailvanta/backend/mailbox";
import { Icon } from "@/components/Icon";
import { mailUrl, viewIcon } from "@/lib/mail/view";
import { MailSwitch } from "./MailClient";

/** The left side of a mailbox: which email ID, Compose, and its folders and labels. */
export function MailNav({ account, accounts, views, current, unread, gmail }: {
  account: { id: string; email: string }; accounts: { id: string; email: string }[]; views: View[]; current?: string; unread: number | null; gmail: boolean;
}) {
  const currentView = views.find((v) => v.id === current);
  const active = (v: View) => current === v.id || (v.id === "inbox" && currentView?.group === "tabs");
  const link = (v: View) => (
    <Link key={v.id} href={mailUrl(account.id, { v: v.id })} aria-current={active(v) ? "page" : undefined}>
      <Icon name={viewIcon(v)} size={18} /><span>{v.label}</span>
      {v.id === "inbox" && unread ? <b className="count" aria-label={`${unread} unread`}>{unread > 999 ? "999+" : unread}</b> : null}
    </Link>
  );
  const labels = views.filter((v) => v.group === "labels");
  return (
    <aside className="mail-nav">
      <MailSwitch accounts={accounts} current={account.id} />
      <Link className="btn mail-compose" href={`/inbox?new=1&from=${account.id}`}><Icon name="write" size={18} />Compose</Link>
      <nav aria-label="Folders">
        <Link href="/inbox" className="mail-all"><Icon name="mailbox" size={18} /><span>All inboxes</span></Link>
        {views.filter((v) => v.group === "main").map(link)}
        {labels.length > 0 && <><h2>{gmail ? "Labels" : "Folders"}</h2>{labels.map(link)}</>}
      </nav>
    </aside>
  );
}
