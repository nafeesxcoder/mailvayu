import type { Metadata } from "next";
import Link from "next/link";
import { listAccounts, PRESETS } from "@mailvanta/backend/accounts";
import { Icon } from "@/components/Icon";
import { EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { one } from "@/lib/mail/view";
import "./mail.css";

export const metadata: Metadata = { title: "Mailboxes" };

/** Every connected email ID; opening one shows its whole mailbox, like Gmail or Outlook, inside MailVayu. */
export default async function Mailboxes({ searchParams }: PageProps<"/mail">) {
  const { workspace } = await requireUser();
  const q = one((await searchParams).q).trim().toLowerCase().slice(0, 100);
  const accounts = await listAccounts(workspace.id);
  const shown = q ? accounts.filter((a) => a.email.includes(q) || a.fromName.toLowerCase().includes(q)) : accounts;
  return (
    <>
      <PageHead art="contact" title="Mailboxes" text="Open any connected email ID and use it right here: every folder, Gmail’s tabs, replies, stars, archive and spam, without going to Gmail or Outlook." />
      {!accounts.length ? (
        <section className="panel empty">
          <EmptyArt name="inbox" />
          <h2>No email IDs connected yet</h2>
          <p>Connect an email ID and its mailbox shows up here.</p>
          <Link className="btn" href="/accounts/new"><Icon name="plus" />Connect email ID</Link>
        </section>
      ) : (
        <>
          {accounts.length > 8 && (
            <form className="mail-search mailbox-filter" role="search">
              <input name="q" defaultValue={q} placeholder={`Find one of your ${accounts.length.toLocaleString("en-IN")} email IDs`} aria-label="Find an email ID" />
              <button className="btn outline small">Find</button>
            </form>
          )}
          <div className="mailbox-grid">
            {shown.map((a) => a.imapHost ? (
              <Link key={a.id} className="panel mailbox-card" href={`/mail/${a.id}`}>
                <span className="mail-avatar" aria-hidden="true">{(a.fromName || a.email)[0].toUpperCase()}</span>
                <span className="mailbox-who"><b>{a.email}</b><small>{a.fromName} · {PRESETS[a.provider].label}</small>
                  {a.imapError ? <small className="error">{a.imapError}</small> : null}</span>
                <span className="link">Open <Icon name="arrow" size={16} /></span>
              </Link>
            ) : (
              <section key={a.id} className="panel mailbox-card off">
                <span className="mail-avatar" aria-hidden="true">{(a.fromName || a.email)[0].toUpperCase()}</span>
                <span className="mailbox-who"><b>{a.email}</b><small>Reading mail isn’t set up for this email ID.</small></span>
                <Link className="link" href={`/accounts/${a.id}`}>Set up</Link>
              </section>
            ))}
          </div>
          {!shown.length && <p className="fine">No email ID matches “{q}”.</p>}
        </>
      )}
    </>
  );
}
