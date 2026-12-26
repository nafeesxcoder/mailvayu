import Link from "next/link";
import { supportInbox, SUPPORT_TOPICS, type Topic } from "@mailvanta/backend/support";
import { dateTime } from "@/components/admin/AdminNav";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, PageHead } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import "../../../(app)/support/support.css";

export const generateMetadata = () => adminTitle("Support · Admin");
const SHOWS = [["open", "Waiting"], ["answered", "Replied"], ["closed", "Closed"], ["all", "All"]] as const;
type Show = (typeof SHOWS)[number][0];
const LABEL: Record<string, string> = { open: "Waiting", answered: "Replied", closed: "Closed" };

/** Help requests from people using MailVayu, waiting ones first. */
export default async function AdminSupport({ searchParams }: PageProps<"/admin/support">) {
  const viewer = await requirePlatformAdmin();
  const sp = await searchParams;
  const show: Show = SHOWS.some(([s]) => s === sp.show) ? (sp.show as Show) : "open";
  const { rows, counts } = await supportInbox(viewer, show);
  return (
    <>
      <PageHead title="Support" text="Requests from people using MailVayu. Reply here and they get it by email. Cancel or refund a plan from the request." />
      <Done text={sp.done} />
      <nav className="chips" aria-label="Show">{SHOWS.map(([s, label]) => (
        <Link key={s} href={`/admin/support${s === "open" ? "" : `?show=${s}`}`} aria-current={s === show ? "page" : undefined}>{label}{s !== "all" ? ` (${counts[s] ?? 0})` : ""}</Link>
      ))}</nav>
      <section className="panel flush">
        {rows.length === 0 ? <div className="empty"><h2>{show === "open" ? "Nothing waiting" : "No requests here"}</h2><p>Requests people send from Support in the app appear here.</p></div> : (
          <ul className="support-list">{rows.map((r) => (
            <li key={r.id}><Link href={`/admin/support/${r.id}`}>
              <b>{SUPPORT_TOPICS[r.topic as Topic] ?? r.topic} · {r.name ?? "Deleted user"} <span className="fine">({r.email ?? "–"}, {r.workspace})</span></b>
              <Badge>{LABEL[r.status] ?? r.status}</Badge>
              <small>{dateTime(r.updatedAt)} · {r.last}</small>
            </Link></li>
          ))}</ul>
        )}
      </section>
    </>
  );
}
