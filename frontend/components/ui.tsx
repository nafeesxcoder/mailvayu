import type { ReactNode } from "react";
import Link from "next/link";
import { Icon, type IconName } from "./Icon";

type PageHeadProps = {
  title: string;
  text?: ReactNode;
  back?: { href: string; label: string };
  action?: ReactNode;
};

export function PageHead({ title, text, back, action }: PageHeadProps) {
  return (
    <header className="page-head">
      <div>
        {back && <Link className="link back" href={back.href}><Icon name="back" size={16} />{back.label}</Link>}
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {action}
    </header>
  );
}

const tones: Record<string, string> = {
  Sent: "ok", Opened: "info", Clicked: "violet", Active: "ok", Connected: "ok", Sending: "info", Trial: "info", Scheduled: "violet", "Needs attention": "warn", Paused: "warn",
  Subscribed: "ok", Unsubscribed: "warn", Bounced: "warn", "Marked as spam": "bad", Failed: "bad",
  Interested: "ok", Admin: "violet", Blocked: "bad", Unconfirmed: "warn", Paying: "ok", "Payment failed": "bad", "Meeting booked": "violet", "Not interested": "", "Not now": "warn", Replied: "ok", "No reply yet": "",
};
export function Badge({ children }: { children: string }) {
  return <span className={`badge ${tones[children] ?? ""}`}>{children}</span>;
}

type Metric = [label: string, value: string, icon?: IconName];

export function Stats({ items, compact = false }: { items: Metric[]; compact?: boolean }) {
  return (
    <dl className={compact ? "stats secondary" : "stats"}>
      {items.map(([label, value, icon]) => (
        <div key={label}>
          <dt>{icon && <span><Icon name={icon} size={19} /></span>}{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EmptyArt({ name }: { name: "inbox" | "campaign" | "contacts" }) {
  return <img className="empty-art" src={`/brand/${name}.webp`} width={164} height={164} alt="" />;
}

/** Marks pages that still show sample data. */
export function SampleNote() {
  return <p className="notice sample">This page shows sample data for now, not your own.</p>;
}

export const num = (n: number) => n.toLocaleString("en-US");
export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

export type CampaignRow = { id?: string; name: string; list: string; status: string; sent: number; opened: number; clicked: number; when: string };

export function CampaignTable({ rows }: { rows: CampaignRow[] }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Campaigns">
      <table className="campaign-table">
        <thead><tr><th>Campaign</th><th>Status</th><th className="n">Sent</th><th className="n">Opened</th><th className="n">Clicked</th><th>Date</th></tr></thead>
        <tbody>
          {rows.map((c, i) => (
            <tr key={c.id ?? i} data-sent={c.sent > 0}>
              <td><div className="campaign-name"><Icon name="campaign" size={18} />{c.id ? <Link className="row-link" href={`/campaigns/${c.id}`}><strong>{c.name || "Untitled campaign"}</strong><small>{c.list}</small></Link> : <span><strong>{c.name}</strong><small>{c.list}</small></span>}</div></td>
              <td><Badge>{c.status}</Badge></td>
              <td className="n" data-label="Sent">{c.sent ? num(c.sent) : "–"}</td>
              <td className="n" data-label="Opened">{pct(c.opened, c.sent)}</td>
              <td className="n" data-label="Clicked">{pct(c.clicked, c.sent)}</td>
              <td>{c.when}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
