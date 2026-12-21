"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/lib/auth/actions";
import { switchWorkspace } from "@/lib/team/actions";
import { Icon, type IconName } from "./Icon";
import { Logo } from "./Logo";

const items: { href: string; label: string; icon: IconName }[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/inbox", label: "Inbox", icon: "inbox" },
  { href: "/campaigns", label: "Campaigns", icon: "campaign" },
  { href: "/contacts", label: "Contacts", icon: "contacts" },
  { href: "/accounts", label: "Email accounts", icon: "account" },
  { href: "/team", label: "Team", icon: "team" },
  { href: "/billing", label: "Billing", icon: "billing" },
  { href: "/settings", label: "Settings", icon: "settings" },
];
const admin = { href: "/admin", label: "Admin", icon: "admin" as IconName };

export function Sidebar({ name, workspace, isAdmin, unread = 0, workspaces = [], workspaceId }: { name: string; workspace: string; isAdmin: boolean; unread?: number; workspaces?: { id: string; name: string }[]; workspaceId?: string }) {
  const path = usePathname();
  return (
    <aside className="sidebar">
      <Link href="/dashboard" className="sidebar-logo"><Logo variant="sidebar" height={32} /></Link>
      <nav aria-label="Main">
        {(isAdmin ? [...items, admin] : items).map((i) => (
          <Link key={i.href} href={i.href} aria-current={path.startsWith(i.href) ? "page" : undefined}>
            <Icon name={i.icon} /><span>{i.label}</span>{i.href === "/inbox" && unread > 0 && <em className="count" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</em>}
          </Link>
        ))}
      </nav>
      <div className="sidebar-user">
        <div><b>{name}</b>{workspaces.length > 1
          ? <form action={switchWorkspace}><select name="workspaceId" defaultValue={workspaceId} aria-label="Switch workspace" onChange={(e) => e.currentTarget.form?.requestSubmit()}>{workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select><noscript><button>Switch</button></noscript></form>
          : <span>{workspace}</span>}</div>
        <form action={logout}><button>Log out</button></form>
      </div>
    </aside>
  );
}
