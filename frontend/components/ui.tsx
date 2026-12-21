import type { ReactNode } from "react";
import { campaigns, num, pct, type Campaign } from "@/lib/sample";

export function PageHead({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <header className="page-head"><div><h1>{title}</h1><p>{text}</p></div>{action}</header>;
}

/** Marks pages that still show lib/sample.ts. Remove it from each page once its data is real. */
export function SampleNote() {
  return <p className="notice sample">This page shows sample data for now, not your own.</p>;
}

const tones: Record<string, string> = {
  Sent: "ok", Active: "ok", Connected: "ok", Sending: "info", Trial: "info", Scheduled: "violet", "Needs attention": "warn", Paused: "warn",
  Subscribed: "ok", Unsubscribed: "warn", Bounced: "warn", "Marked as spam": "bad",
};
export function Badge({ children }: { children: string }) {
  return <span className={`badge ${tones[children] ?? ""}`}>{children}</span>;
}

export function Stats({ items }: { items: [label: string, value: string][] }) {
  return <dl className="stats">{items.map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>;
}

export function CampaignTable({ rows = campaigns }: { rows?: Campaign[] }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Campaigns">
      <table>
        <thead><tr><th>Campaign</th><th>Status</th><th className="n">Sent</th><th className="n">Opened</th><th className="n">Clicked</th><th>Date</th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.name}>
              <td><strong>{c.name}</strong><small>{c.list}</small></td>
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
