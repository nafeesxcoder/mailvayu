import type { ReactNode } from "react";
import Link from "next/link";

export function PageHead({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <header className="page-head"><div><h1>{title}</h1><p>{text}</p></div>{action}</header>;
}

const tones: Record<string, string> = {
  Sent: "ok", Active: "ok", Connected: "ok", Sending: "info", Trial: "info", Scheduled: "violet", "Needs attention": "warn", Paused: "warn",
  Subscribed: "ok", Unsubscribed: "warn", Bounced: "warn", "Marked as spam": "bad", Failed: "bad",
  Interested: "ok", Admin: "violet", Blocked: "bad", Unconfirmed: "warn", Paying: "ok", "Payment failed": "bad", "Meeting booked": "violet", "Not interested": "", "Not now": "warn", Replied: "info",
};
export function Badge({ children }: { children: string }) {
  return <span className={`badge ${tones[children] ?? ""}`}>{children}</span>;
}

export function Stats({ items }: { items: [label: string, value: string][] }) {
  return <dl className="stats">{items.map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>;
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
      <table>
        <thead><tr><th>Campaign</th><th>Status</th><th className="n">Sent</th><th className="n">Opened</th><th className="n">Clicked</th><th>Date</th></tr></thead>
        <tbody>
          {rows.map((c, i) => (
            <tr key={c.id ?? i}>
              <td>{c.id ? <Link className="row-link" href={`/campaigns/${c.id}`}><strong>{c.name || "Untitled campaign"}</strong><small>{c.list}</small></Link> : <><strong>{c.name}</strong><small>{c.list}</small></>}</td>
              <td><Badge>{c.status}</Badge></td>
              <td className="n">{c.sent ? num(c.sent) : "–"}</td>
              <td className="n">{pct(c.opened, c.sent)}</td>
              <td className="n">{pct(c.clicked, c.sent)}</td>
              <td>{c.when}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
