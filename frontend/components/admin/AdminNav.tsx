import Link from "next/link";

const tabs = [["/admin", "Overview"], ["/admin/workspaces", "Workspaces"], ["/admin/users", "Users"], ["/admin/campaigns", "Live campaigns"], ["/admin/messages", "Messages"], ["/admin/audit", "Audit log"]] as const;

export function AdminNav({ current }: { current: (typeof tabs)[number][0] }) {
  return <nav className="tabs" aria-label="Admin">{tabs.map(([href, label]) => <Link key={href} href={href} aria-current={href === current ? "page" : undefined}>{label}</Link>)}</nav>;
}

export const billingLabel: Record<string, string> = { none: "No plan yet", trialing: "Trial", active: "Paying", past_due: "Payment failed", cancelled: "Cancelled", manual: "Set by admin" };
export const dateTime = (d: Date | string | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(d)) : "–");
export const dateOnly = (d: Date | string | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(d)) : "–");
