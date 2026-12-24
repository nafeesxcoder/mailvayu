import Link from "next/link";
import { ForgetFlash } from "@/components/ForgetFlash";

const tabs = [["/contacts", "All contacts"], ["/contacts/lists", "Lists"], ["/contacts/suppressed", "Unsubscribed"]] as const;

export function ContactsNav({ current }: { current: (typeof tabs)[number][0] }) {
  return <nav className="tabs" aria-label="Contacts">{tabs.map(([href, label]) => <Link key={href} href={href} aria-current={href === current ? "page" : undefined}>{label}</Link>)}</nav>;
}

/** The message an action left in the URL after redirecting, e.g. "Contact deleted." It's shown once: a refresh doesn't bring it back. */
export function Done({ text }: { text?: string | string[] }) {
  return typeof text === "string" && text.length < 200 ? <p className="notice ok" role="status">{text}<ForgetFlash /></p> : null;
}

const reasons = { unsubscribed: "Unsubscribed", bounced: "Bounced", complained: "Marked as spam", manual: "Blocked by you" } as const;
export const reasonLabel = (r: keyof typeof reasons) => reasons[r];

export const formatDate = (d: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(d);
