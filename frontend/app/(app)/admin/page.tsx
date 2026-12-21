import type { Metadata } from "next";
import { Badge, PageHead, Stats } from "@/components/ui";
import { adminOverview } from "@mailvanta/backend/admin";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { num } from "@/components/ui";

export const metadata: Metadata = { title: "Admin" };

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default async function Admin() {
  const { rows, totals } = await adminOverview(await requirePlatformAdmin());
  return (
    <>
      <PageHead title="Admin" text="Every workspace on MailVanta." />
      <Stats items={[["Workspaces", num(totals.workspaces)], ["Users", num(totals.users)], ["Confirmed users", num(totals.verified)], ["Paused", num(totals.paused)]]} />
      <section className="panel flush"><h2>{totals.workspaces > rows.length ? `Newest ${rows.length} workspaces` : "Workspaces"}</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Workspaces"><table>
          <thead><tr><th>Workspace</th><th>Owner</th><th>Plan</th><th>Status</th><th className="n">Members</th><th>Created</th></tr></thead>
          <tbody>{rows.map((w) => <tr key={w.id}><td><strong>{w.name}</strong></td><td>{w.owner ?? "–"}</td><td>{w.plan[0].toUpperCase() + w.plan.slice(1)}</td><td><Badge>{w.status === "active" ? "Active" : "Paused"}</Badge></td><td className="n">{num(w.seats ?? 0)}</td><td>{date.format(w.createdAt)}</td></tr>)}</tbody>
        </table></div>
      </section>
    </>
  );
}
