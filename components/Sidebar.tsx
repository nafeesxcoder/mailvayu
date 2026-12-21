"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./Icon";
import { Logo } from "./Logo";

const items: { href: string; label: string; icon: IconName }[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/campaigns", label: "Campaigns", icon: "campaign" },
  { href: "/accounts", label: "Email accounts", icon: "account" },
  { href: "/admin", label: "Admin", icon: "admin" },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <aside className="sidebar">
      <Link href="/dashboard" className="sidebar-logo"><Logo variant="sidebar" height={32} /></Link>
      <nav aria-label="Main">
        {items.map((i) => (
          <Link key={i.href} href={i.href} aria-current={path.startsWith(i.href) ? "page" : undefined}>
            <Icon name={i.icon} /><span>{i.label}</span>
          </Link>
        ))}
      </nav>
      <p className="sidebar-note">Preview with sample data</p>
    </aside>
  );
}
