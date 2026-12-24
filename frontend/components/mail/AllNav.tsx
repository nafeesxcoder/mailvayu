import Link from "next/link";
import type { Filter } from "@mailvanta/backend/inbox";
import { Icon, type IconName } from "@/components/Icon";
import { FolderPicker } from "./MailClient";

const SHOWN = 12;

type Place = { id: Filter; label: string; title: string; icon: IconName; group: "main" | "leads"; empty: string };

/** All inboxes' views, shown on the left like Gmail's folders and labels. */
export const INBOX_VIEWS: Place[] = [
  { id: "all", label: "All inboxes", title: "All inboxes", icon: "mailbox", group: "main", empty: "New mail from the last 30 days shows here a few minutes after it arrives." },
  { id: "unread", label: "Unread", title: "Unread", icon: "inbox", group: "main", empty: "No unread mail. You’re all caught up." },
  { id: "replies", label: "Campaign replies", title: "Campaign replies", icon: "reply", group: "main", empty: "No replies to your campaigns yet. They show here a few minutes after they arrive." },
  { id: "spam", label: "Spam", title: "Spam", icon: "spam", group: "main", empty: "No spam. Nice." },
  { id: "interested", label: "Interested", title: "Interested", icon: "star", group: "leads", empty: "Nobody is marked Interested yet. Open a conversation to mark it." },
  { id: "meeting", label: "Meeting booked", title: "Meeting booked", icon: "calendar", group: "leads", empty: "Nobody is marked Meeting booked yet. Open a conversation to mark it." },
  { id: "not_now", label: "Not now", title: "Not now", icon: "clock", group: "leads", empty: "Nobody is marked Not now yet." },
  { id: "not_interested", label: "Not interested", title: "Not interested", icon: "close", group: "leads", empty: "Nobody is marked Not interested yet." },
];

const viewPath = (id: Filter) => (id === "all" ? "/inbox" : `/inbox?f=${id}`);

/**
 * The left side of All inboxes and Sent, like Gmail: Compose, the views, the lead labels, and the email IDs that
 * open one mailbox. On phones it becomes one menu next to Compose, and the email IDs are in the top bar instead.
 */
export function AllNav({ current, accounts, unread = 0 }: { current: Filter | "sent" | "compose"; accounts: { id: string; email: string }[]; unread?: number }) {
  const count = unread > 999 ? "999+" : unread;
  const main = INBOX_VIEWS.filter((v) => v.group === "main");
  const leads = INBOX_VIEWS.filter((v) => v.group === "leads");
  const link = (v: Place) => (
    <Link key={v.id} href={viewPath(v.id)} aria-current={current === v.id ? "page" : undefined}>
      <Icon name={v.icon} size={18} /><span>{v.label}</span>
      {v.id === "all" && unread > 0 && <b className="count" aria-label={`${unread} unread`}>{count}</b>}
    </Link>
  );
  const sent = <Link key="sent" href="/sent" aria-current={current === "sent" ? "page" : undefined}><Icon name="sent" size={18} /><span>Sent</span></Link>;
  const option = (v: Place) => <option key={v.id} value={viewPath(v.id)}>{v.label}{v.id === "all" && unread ? ` (${count})` : ""}</option>;
  const picked = current === "sent" ? "/sent" : current === "compose" ? "/inbox" : viewPath(current);
  return (
    <aside className="mail-nav folder-nav">
      <FolderPicker current={picked}>
        {main.slice(0, 3).map(option)}
        <option value="/sent">Sent</option>
        {option(main[3])}
        <optgroup label="Leads">{leads.map(option)}</optgroup>
      </FolderPicker>
      {current === "compose"
        ? <Link className="btn outline mail-compose" href="/inbox"><Icon name="back" size={18} />Back to inbox</Link>
        : <Link className="btn mail-compose" href="/inbox?new=1"><Icon name="write" size={18} />Compose</Link>}
      <nav aria-label="All inboxes">
        {main.slice(0, 3).map(link)}
        {sent}
        {link(main[3])}
        <h2>Leads</h2>
        {leads.map(link)}
        {accounts.length > 0 && <h2>Email IDs</h2>}
        {accounts.slice(0, SHOWN).map((a) => <Link key={a.id} href={`/mail/${a.id}`} title={a.email}><span className="mail-dot" aria-hidden="true">{a.email[0].toUpperCase()}</span><span>{a.email}</span></Link>)}
        {accounts.length > SHOWN && <Link href="/mail"><Icon name="arrow" size={18} /><span>All {accounts.length.toLocaleString("en-IN")} email IDs</span></Link>}
      </nav>
    </aside>
  );
}
