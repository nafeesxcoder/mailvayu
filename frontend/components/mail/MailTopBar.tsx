"use client";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { startNavigating } from "./NavProgress";

type Account = { id: string; email: string };

/**
 * Chooses the mailbox: All inboxes or one email ID. A menu of links, so it works before the page's script loads,
 * and an email ID can open in a new tab. With many email IDs it has a search box.
 */
function MailboxMenu({ accounts, current }: { accounts: Account[]; current: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const path = usePathname();
  const label = current === "all" ? "All inboxes" : accounts.find((a) => a.id === current)?.email ?? "Choose a mailbox";
  const find = q.trim().toLowerCase();
  const shown = find ? accounts.filter((a) => a.email.toLowerCase().includes(find)) : accounts;

  // Closes when another page opens, or on a click outside it.
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);
  useEffect(() => { if (open) setQ(""); }, [open]);

  // Arrow keys move between the choices; Escape closes and goes back to the button.
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open) { setOpen(false); button.current?.focus(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (!open) { setOpen(true); return; }
    const items = [...(box.current?.querySelectorAll<HTMLElement>(".mail-switch-menu :is(input, a)") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[e.key === "ArrowDown" ? Math.min(items.length - 1, at + 1) : Math.max(0, at - 1)]?.focus();
  };
  const pick = (id: string) => () => { setOpen(false); if (id !== current) startNavigating(); };

  return (
    <div className="mail-switch" ref={box} data-open={open} onKeyDown={keys}>
      <button ref={button} type="button" className="mail-switch-button" aria-expanded={open} aria-controls="mailbox-menu" onClick={() => setOpen(!open)}>
        <Icon name="mailbox" size={18} />
        <span><span className="sr">Open mailbox: </span>{label}</span>
        <Icon name="next" size={15} />
      </button>
      <div id="mailbox-menu" className="mail-switch-menu" hidden={!open}>
        {accounts.length > 7 && (
          <input type="search" className="mail-switch-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an email ID" aria-label="Find an email ID" />
        )}
        <ul>
          {!find && (
            <li className="mail-switch-all"><Link href="/inbox" aria-current={current === "all" ? "page" : undefined} onClick={pick("all")}>
              <span className="mail-switch-mark" data-all="true"><Icon name="inbox" size={15} /></span>
              <span className="mail-switch-label">All inboxes</span>
              {current === "all" && <Icon name="check" size={16} />}
            </Link></li>
          )}
          {shown.map((a) => (
            <li key={a.id}><Link href={`/mail/${a.id}`} aria-current={current === a.id ? "page" : undefined} onClick={pick(a.id)}>
              <span className="mail-switch-mark" aria-hidden="true">{a.email[0]?.toUpperCase()}</span>
              <span className="mail-switch-label">{a.email}</span>
              {current === a.id && <Icon name="check" size={16} />}
            </Link></li>
          ))}
          {find && !shown.length && <li className="mail-switch-none">No email ID matches “{q.trim()}”</li>}
        </ul>
      </div>
    </div>
  );
}

/**
 * The mail app's top bar: back to the dashboard, and the mailbox switch: All inboxes or one email ID.
 * Sent, Spam and the lead labels are on the left side, so they aren't repeated here.
 */
export function MailTopBar({ accounts, name }: { accounts: Account[]; name: string }) {
  const { account } = useParams<{ account?: string }>();
  const path = usePathname();
  // Sent is part of All inboxes. The Inbox page is itself where a mailbox is chosen.
  const current = account && accounts.some((a) => a.id === account) ? account
    : path.startsWith("/inbox") || path.startsWith("/sent") ? "all" : "";
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (
    <header className="mail-top">
      <Link className="mail-exit" href="/dashboard" aria-label="Back to dashboard" title="Back to the MailVayu dashboard"><Icon name="back" size={18} /><span>Back to dashboard</span></Link>
      <Link className="mail-brand" href="/mail" aria-label="Inbox"><Logo variant="sidebar" height={26} /></Link>
      <MailboxMenu accounts={accounts} current={current} />
      <span className="avatar mail-me" title={name} aria-hidden="true">{initials}</span>
    </header>
  );
}
