import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requestFor, STATUS_FOR_CUSTOMER, SUPPORT_TOPICS, type Topic } from "@mailvanta/backend/support";
import { Done } from "@/components/contacts/ContactsNav";
import { ReplyForm } from "@/components/support/SupportForms";
import { Badge, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import "../support.css";

export const metadata: Metadata = { title: "Support request" };
const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(d);

/** One request and its replies. Other workspaces' requests don't exist here. */
export default async function SupportRequest({ params, searchParams }: PageProps<"/support/[id]">) {
  const user = await requireUser();
  const [{ id }, { done }] = await Promise.all([params, searchParams]);
  const r = await requestFor(user.workspace.id, id);
  if (!r) notFound();
  return (
    <>
      <PageHead back={{ href: "/support", label: "Support" }} title={SUPPORT_TOPICS[r.topic as Topic] ?? "Support request"}
        text={<Badge>{STATUS_FOR_CUSTOMER[r.status as keyof typeof STATUS_FOR_CUSTOMER] ?? r.status}</Badge>} />
      <Done text={done} />
      <div className="support-thread">{r.messages.map((m) => (
        <article className="panel support-msg" key={m.id} data-staff={m.staff}>
          <header><b>{m.staff ? "MailVayu support" : m.author ?? "You"}</b><small>{when(m.createdAt)}</small></header>
          <p className="mail-text">{m.body}</p>
        </article>
      ))}</div>
      <section className="panel"><ReplyForm id={r.id} closed={r.status === "closed"} /></section>
    </>
  );
}
