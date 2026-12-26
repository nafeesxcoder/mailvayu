import type { Metadata } from "next";
import Link from "next/link";
import { REFUND_HOURS } from "@mailvanta/backend/billing";
import { myRequests, STATUS_FOR_CUSTOMER, SUPPORT_TOPICS, type Topic } from "@mailvanta/backend/support";
import { Done } from "@/components/contacts/ContactsNav";
import { NewRequestForm } from "@/components/support/SupportForms";
import { Badge, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import "./support.css";

export const metadata: Metadata = { title: "Support" };
const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(d);

/** Ask MailVayu for help, cancel a plan, and see earlier requests. */
export default async function Support({ searchParams }: PageProps<"/support">) {
  const user = await requireUser();
  const [{ topic, done }, requests] = await Promise.all([searchParams, myRequests(user.workspace.id)]);
  // Only the owner or an admin can cancel the plan.
  const topics = (Object.entries(SUPPORT_TOPICS) as [Topic, string][]).filter(([t]) => t !== "cancel" || user.role !== "member");
  return (
    <>
      <PageHead title="Support" text="Ask us anything about your plan, payments, email IDs or sending. We reply here and by email, usually within one working day." />
      <Done text={done} />
      <section className="panel">
        <h2>How can we help?</h2>
        <NewRequestForm topics={topics} defaultTopic={typeof topic === "string" ? topic : undefined} refundHours={REFUND_HOURS} />
      </section>
      <section className="panel flush">
        <div className="panel-heading"><h2>Your requests</h2></div>
        {requests.length ? (
          <ul className="support-list">{requests.map((r) => (
            <li key={r.id}><Link href={`/support/${r.id}`}>
              <b>{SUPPORT_TOPICS[r.topic as Topic] ?? r.topic}</b>
              <Badge>{STATUS_FOR_CUSTOMER[r.status as keyof typeof STATUS_FOR_CUSTOMER] ?? r.status}</Badge>
              <small>{when(r.updatedAt)} · {r.first}</small>
            </Link></li>
          ))}</ul>
        ) : <p className="fine pad">Nothing yet. Requests you send appear here with our replies.</p>}
      </section>
    </>
  );
}
