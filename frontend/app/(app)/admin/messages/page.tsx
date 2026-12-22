import Link from "next/link";
import { contactInbox } from "@mailvanta/backend/admin";
import { TOPICS } from "@mailvanta/backend/site";
import { AdminNav, dateTime } from "@/components/admin/AdminNav";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, PageHead } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { markMessage } from "@/lib/admin/actions";

export const generateMetadata = () => adminTitle("Messages · Admin");

/** Messages people sent through the website's contact form. */
export default async function Messages({ searchParams }: PageProps<"/admin/messages">) {
  const viewer = await requirePlatformAdmin();
  const sp = await searchParams;
  const show = sp.show === "handled" ? "handled" : "waiting";
  const { rows, waiting } = await contactInbox(viewer, { show });
  const back = `/admin/messages${show === "handled" ? "?show=handled" : ""}`;
  return (
    <>
      <PageHead title="Admin" text="Messages from the website’s contact form. Reply by email, then mark them handled." />
      <AdminNav current="/admin/messages" />
      <Done text={sp.done} />
      <nav className="chips" aria-label="Show"><Link href="/admin/messages" aria-current={show === "waiting" ? "page" : undefined}>Waiting ({waiting})</Link><Link href="/admin/messages?show=handled" aria-current={show === "handled" ? "page" : undefined}>Handled</Link></nav>
      {rows.length === 0 ? <section className="panel empty"><h2>{show === "waiting" ? "Nothing waiting" : "Nothing handled yet"}</h2><p>New messages from the Contact page appear here.</p></section> : rows.map((m) => (
        <section className="panel message-card" key={m.id}>
          <div className="between"><h2>{m.name}{m.company && <small className="fine"> · {m.company}</small>}</h2><Badge>{TOPICS[m.topic as keyof typeof TOPICS] ?? "General question"}</Badge></div>
          <p className="fine"><a className="link" href={`mailto:${m.email}?subject=${encodeURIComponent("Re: your message to MailVanta")}`}>{m.email}</a>{m.phone && <> · <a className="link" href={`tel:${m.phone.replace(/[^+\d]/g, "")}`}>{m.phone}</a></>} · {dateTime(m.createdAt)}</p>
          <p className="mail-text">{m.message}</p>
          <form action={markMessage} className="row"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="handled" value={m.handledAt ? "false" : "true"} />
            <button className="btn outline small">{m.handledAt ? "Move back to waiting" : "Mark handled"}</button>
            {m.handledAt && <small className="fine">Handled by {m.handledBy} · {dateTime(m.handledAt)}</small>}</form>
        </section>
      ))}
    </>
  );
}
