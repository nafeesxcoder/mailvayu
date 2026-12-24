"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { logout } from "@/lib/auth/actions";
import { switchWorkspace } from "@/lib/team/actions";
import { Icon, type IconName } from "./Icon";
import { Logo } from "./Logo";

type Item = { href: string; label: string; icon: IconName };
const main: Item[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/inbox", label: "Inbox", icon: "inbox" },
  { href: "/mail", label: "Mailboxes", icon: "mailbox" },
  { href: "/sent", label: "Sent", icon: "sent" },
  { href: "/campaigns", label: "Campaigns", icon: "megaphone" },
  { href: "/contacts", label: "Contacts", icon: "contacts" },
  { href: "/accounts", label: "Email accounts", icon: "account" },
];
const settings: Item[] = [
  { href: "/team", label: "Team", icon: "team" },
  { href: "/billing", label: "Billing", icon: "billing" },
  { href: "/settings", label: "Settings", icon: "settings" },
];
const admin: Item = { href: "/admin", label: "Admin", icon: "admin" };

type SidebarProps = {
  name: string;
  workspace: string;
  isAdmin: boolean;
  unread?: number;
  workspaces?: { id: string; name: string }[];
  workspaceId?: string;
};

export function Sidebar({ name, workspace, isAdmin, unread = 0, workspaces = [], workspaceId }: SidebarProps) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const navLink = (item: Item) => (
    <Link key={item.href} href={item.href} aria-current={path.startsWith(item.href) ? "page" : undefined} onClick={() => setOpen(false)}>
      <Icon name={item.icon} /><span>{item.label}</span>
      {item.href === "/inbox" && unread > 0 && <span className="count" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );

  return (
    <aside className="sidebar" onKeyDown={(e) => { if (open && e.key === "Escape") { setOpen(false); menuButton.current?.focus(); } }}>
      <div className="sidebar-head">
        <Link href="/dashboard" onClick={() => setOpen(false)}><Logo variant="sidebar" /></Link>
        <button ref={menuButton} className="nav-toggle" aria-expanded={open} aria-controls="workspace-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
          <Icon name={open ? "close" : "menu"} size={23} />
        </button>
      </div>
      <div id="workspace-menu" className={open ? "sidebar-body expanded" : "sidebar-body"}>
        <div className="workspace">
          <span><Icon name="workspace" size={19} /></span>
          {workspaces.length > 1
            ? <form action={switchWorkspace}>
                <select name="workspaceId" defaultValue={workspaceId} aria-label="Switch workspace" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
                  {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                <noscript><button className="btn outline small">Switch</button></noscript>
              </form>
            : <b title={workspace}>{workspace}</b>}
        </div>
        <nav aria-label="Main">
          <h2>Menu</h2>
          {main.map(navLink)}
          <h2>Workspace</h2>
          {(isAdmin ? [...settings, admin] : settings).map(navLink)}
        </nav>
        <div className="sidebar-user">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <b title={name}>{name}</b>
          <form action={logout}><button aria-label="Log out" title="Log out"><Icon name="exit" size={19} /></button></form>
        </div>
      </div>
    </aside>
  );
}
