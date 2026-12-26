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
  { href: "/campaigns", label: "Send emails", icon: "megaphone" },
  { href: "/contacts", label: "Contacts", icon: "contacts" },
  { href: "/mail", label: "Inbox", icon: "mailbox" },
];
const settings: Item[] = [
  { href: "/accounts", label: "Email IDs", icon: "account" },
  { href: "/team", label: "Team", icon: "team" },
  { href: "/billing", label: "Plan & billing", icon: "billing" },
  { href: "/settings", label: "Settings", icon: "settings" },
  { href: "/support", label: "Support", icon: "help" },
];
const admin: Item = { href: "/admin", label: "Admin", icon: "admin" };

type SidebarProps = {
  name: string;
  role: "owner" | "admin" | "member";
  workspace: string;
  isAdmin: boolean;
  unread?: number;
  workspaces?: { id: string; name: string }[];
  workspaceId?: string;
};

export function Sidebar({ name, role, workspace, isAdmin, unread = 0, workspaces = [], workspaceId }: SidebarProps) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const navLink = (item: Item) => (
    <Link key={item.href} href={item.href} title={compact ? item.label : undefined} aria-current={path === item.href || path.startsWith(item.href + "/") ? "page" : undefined} onClick={() => setOpen(false)}>
      <Icon name={item.icon} size={19} /><span className="nav-label">{item.label}</span>
      {item.href === "/mail" && unread > 0 && <span className="count" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );

  return (
    <aside className="sidebar" data-compact={compact}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => { if (open && e.key === "Escape") { setOpen(false); menuButton.current?.focus(); } }}>
      <div className="sidebar-head">
        <Link href="/dashboard" onClick={() => setOpen(false)}><Logo variant="sidebar" height={27} /></Link>
        <button type="button" className="nav-compact" aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} title={compact ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCompact(!compact)}>
          <Icon name="sidebar" size={18} />
        </button>
        <button ref={menuButton} className="nav-toggle" aria-expanded={open} aria-controls="workspace-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
          <Icon name={open ? "close" : "menu"} size={23} />
        </button>
      </div>
      <div id="workspace-menu" className={open ? "sidebar-body expanded" : "sidebar-body"}>
        <div className="workspace">
          <span><Icon name="workspace" size={18} /></span>
          <div>
            <small>Workspace</small>
            {workspaces.length > 1
              ? <form action={switchWorkspace}>
                  <select key={workspaceId} name="workspaceId" defaultValue={workspaceId} aria-label="Switch workspace" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
                    {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                  <Icon name="next" size={15} />
                  <noscript><button className="btn outline small">Switch</button></noscript>
                </form>
              : <b title={workspace}>{workspace}</b>}
          </div>
        </div>
        <nav aria-label="Main">
          <h2>Overview</h2>
          {main.map(navLink)}
          <h2>Manage</h2>
          {(isAdmin ? [...settings, admin] : settings).map(navLink)}
        </nav>
        <div className="sidebar-user">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <div><b title={name}>{name}</b><small>{role}</small></div>
          <form action={logout}><button aria-label="Log out" title="Log out"><Icon name="exit" size={19} /></button></form>
        </div>
      </div>
    </aside>
  );
}
