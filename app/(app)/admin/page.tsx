import type { Metadata } from "next";
import { Badge, PageHead, Stats } from "@/components/ui";
import { num, workspaces } from "@/lib/sample";

export const metadata: Metadata = { title: "Admin" };

export default function Admin() {
  const total = (k: "seats" | "sent") => workspaces.reduce((t, w) => t + w[k], 0);
  return (
    <>
      <PageHead title="Admin" text="Every workspace on MailVanta." />
      <Stats items={[["Workspaces", String(workspaces.length)], ["Team members", num(total("seats"))], ["Sent this month", num(total("sent"))], ["Paused", String(workspaces.filter((w) => w.state === "Paused").length)]]} />
      <section className="panel flush"><h2>Workspaces</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Workspaces"><table>
          <thead><tr><th>Workspace</th><th>Plan</th><th>Status</th><th className="n">Members</th><th className="n">Sent this month</th></tr></thead>
          <tbody>{workspaces.map((w) => <tr key={w.name}><td><strong>{w.name}</strong></td><td>{w.plan}</td><td><Badge>{w.state}</Badge></td><td className="n">{w.seats}</td><td className="n">{num(w.sent)}</td></tr>)}</tbody>
        </table></div>
      </section>
    </>
  );
}
