import Link from "next/link";
import { auditEntries } from "@mailvanta/backend/admin";
import { AdminNav, dateTime } from "@/components/admin/AdminNav";
import { PageHead } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";

export const generateMetadata = () => adminTitle("Audit log · Admin");

export default async function Audit() {
  const user = await requirePlatformAdmin();
  const rows = await auditEntries(user);
  return (
    <>
      <PageHead title="Admin" text="Every change made by a platform admin, newest first." />
      <AdminNav current="/admin/audit" />
      <section className="panel flush">
        {rows.length === 0 ? <div className="empty"><h2>No admin changes yet</h2></div> : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Audit log"><table className="records">
            <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="record-name">{dateTime(r.createdAt)}</td><td data-label="Admin">{r.actorEmail}</td>
                <td data-label="Action">{r.targetType === "workspace" ? <Link className="link" href={`/admin/workspaces/${r.targetId}`}>{r.action}</Link> : r.action}</td>
                <td data-label="Details">{r.detail || "–"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
