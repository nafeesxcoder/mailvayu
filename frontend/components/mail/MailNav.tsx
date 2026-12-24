import Link from "next/link";
import type { View } from "@mailvanta/backend/mailbox";
import { Icon } from "@/components/Icon";
import { mailUrl, viewIcon } from "@/lib/mail/view";
import { FolderPicker } from "./MailClient";

/** The left side of a mailbox: Compose, and the email ID's folders and labels. Switching email ID is in the top bar. */
export function MailNav({ account, views, current, unread, gmail }: {
  account: { id: string; email: string }; views: View[]; current?: string; unread: number | null; gmail: boolean;
}) {
  const currentView = views.find((v) => v.id === current);
  const active = (v: View) => current === v.id || (v.id === "inbox" && currentView?.group === "tabs");
  // Inbox opens where Gmail does: the Primary tab for Gmail, the whole inbox elsewhere.
  const path = (v: View) => v.id === "inbox" ? `/mail/${account.id}` : mailUrl(account.id, { v: v.id });
  const count = unread && unread > 999 ? "999+" : unread;
  const link = (v: View) => (
    <Link key={v.id} href={path(v)} aria-current={active(v) ? "page" : undefined}>
      <Icon name={viewIcon(v)} size={18} /><span>{v.label}</span>
      {v.id === "inbox" && unread ? <b className="count" aria-label={`${unread} unread`}>{count}</b> : null}
    </Link>
  );
  const option = (v: View) => <option key={v.id} value={path(v)}>{v.label}{v.id === "inbox" && count ? ` (${count})` : ""}</option>;
  const folders = views.filter((v) => v.group === "main");
  const labels = views.filter((v) => v.group === "labels");
  const selected = folders.find(active) ?? labels.find(active) ?? folders[0];
  const labelTitle = gmail ? "Labels" : "Folders";
  return (
    <aside className="mail-nav folder-nav">
      {selected && <FolderPicker current={path(selected)}>
        {folders.map(option)}
        {labels.length > 0 && <optgroup label={labelTitle}>{labels.map(option)}</optgroup>}
      </FolderPicker>}
      <Link className="btn mail-compose" href={mailUrl(account.id, { v: current, compose: true })} scroll={false}><Icon name="write" size={18} />Compose</Link>
      <nav aria-label="Folders">
        <Link href="/inbox" className="mail-all"><Icon name="mailbox" size={18} /><span>All inboxes</span></Link>
        {folders.map(link)}
        {labels.length > 0 && <><h2>{labelTitle}</h2>{labels.map(link)}</>}
      </nav>
    </aside>
  );
}
