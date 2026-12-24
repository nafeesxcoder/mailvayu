import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listAccounts } from "@mailvanta/backend/accounts";
import { sentDetail } from "@mailvanta/backend/sent";
import { Icon } from "@/components/Icon";
import { AllNav } from "@/components/mail/AllNav";
import { Badge } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sent email" };
const at = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(d);

/** One sent email, as the person received it, with what happened after. */
export default async function SentEmail({ params }: PageProps<"/sent/[kind]/[id]">) {
  const { workspace } = await requireUser();
  const { kind, id } = await params;
  const [m, accounts] = await Promise.all([sentDetail(workspace.id, kind, id), listAccounts(workspace.id)]);
  if (!m) notFound();
  // Shown in a sandbox: no scripts, no forms, no remote content.
  const doc = m.html && `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><base target="_blank">${m.html}`;
  return (
    <div className="mail-layout">
      <AllNav current="sent" accounts={accounts.filter((a) => a.imapHost).map((a) => ({ id: a.id, email: a.email }))} />
      <section className="mail-main mail-read">
      <Link className="link back" href="/sent"><Icon name="back" size={16} />Back to Sent</Link>
      <h1 className="mail-title">{m.subject || "(no subject)"}</h1>
      <p className="fine">To {m.to} · from {m.from}{m.sentAt && ` · ${at(m.sentAt)}`}</p>
      {m.error && <p className="notice bad">Not delivered: {m.error}</p>}
      <section className="sent-facts">
        <div className="row">{m.timeline.map((t) => <span key={t.label}><Badge>{t.label}</Badge> <small className="fine">{at(t.at)}</small></span>)}{!m.timeline.some((t) => t.label === "Replied") && !m.error && <Badge>No reply yet</Badge>}</div>
        <p className="fine">{m.campaign ? <>Part of the campaign <Link className="link" href={`/campaigns/${m.campaign.id}`}>{m.campaign.name}</Link>. </> : null}
          <Link className="link" href={`/inbox?c=${encodeURIComponent(m.conversation)}`}>Open the conversation</Link> to see replies and answer.</p>
      </section>
      {doc ? <iframe className="mail-html mail-frame" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} title={`Email to ${m.to}`} /> : <pre className="mail-text">{m.text}</pre>}
      </section>
    </div>
  );
}
