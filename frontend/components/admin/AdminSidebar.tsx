"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { logout } from "@/lib/auth/actions";
import { Icon, type IconName } from "../Icon";
import { Logo } from "../Logo";

type Item = { href: string; label: string; icon: IconName };
const groups: [string, Item[]][] = [
  ["Business", [
    { href: "/admin", label: "Overview", icon: "dashboard" },
    { href: "/admin/workspaces", label: "Workspaces", icon: "workspace" },
    { href: "/admin/users", label: "Users", icon: "team" },
    { href: "/admin/promo-codes", label: "Promo codes", icon: "billing" },
  ]],
  ["Operations", [
    { href: "/admin/system", label: "System", icon: "refresh" },
    { href: "/admin/campaigns", label: "Live campaigns", icon: "megaphone" },
    { href: "/admin/messages", label: "Messages", icon: "inbox" },
    { href: "/admin/support", label: "Support", icon: "help" },
  ]],
  ["Records", [
    { href: "/admin/audit", label: "Audit log", icon: "clock" },
    { href: "/admin/settings", label: "Settings", icon: "settings" },
  ]],
];

/** The owner's menu: only admin sections, no workspace pages. Uses the same look as the app sidebar. */
export function AdminSidebar({ name, waiting = 0, support = 0 }: { name: string; waiting?: number; support?: number }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const current = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));

  return (
    <aside className="sidebar admin-sidebar" onKeyDown={(e) => { if (open && e.key === "Escape") { setOpen(false); menuButton.current?.focus(); } }}>
      <div className="sidebar-head">
        <Link href="/admin" className="admin-brand" onClick={() => setOpen(false)}>
          <Logo variant="on-dark" height={28} />
          <span className="admin-badge">Owner console</span>
        </Link>
        <button ref={menuButton} className="nav-toggle" aria-expanded={open} aria-controls="admin-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
          <Icon name={open ? "close" : "menu"} size={23} />
        </button>
      </div>
      <div id="admin-menu" className={open ? "sidebar-body expanded" : "sidebar-body"}>
        <nav aria-label="Admin">
          {groups.map(([title, items]) => [
            <h2 key={title}>{title}</h2>,
            ...items.map((item) => (
              <Link key={item.href} href={item.href} aria-current={current(item.href) ? "page" : undefined} onClick={() => setOpen(false)}>
                <Icon name={item.icon} /><span>{item.label}</span>
                {item.href === "/admin/messages" && waiting > 0 && <span className="count" aria-label={`${waiting} waiting`}>{waiting > 99 ? "99+" : waiting}</span>}
                {item.href === "/admin/support" && support > 0 && <span className="count" aria-label={`${support} waiting`}>{support > 99 ? "99+" : support}</span>}
              </Link>
            )),
          ])}
        </nav>
        <div className="sidebar-user">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <div className="admin-who"><b title={name}>{name}</b><small>Platform owner</small></div>
          <form action={logout}><button aria-label="Log out" title="Log out"><Icon name="exit" size={19} /></button></form>
        </div>
      </div>
    </aside>
  );
}
