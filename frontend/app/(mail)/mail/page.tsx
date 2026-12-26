import type { Metadata } from "next";
import Link from "next/link";
import { listAccounts, PRESETS } from "@mailvanta/backend/accounts";
import { unreadCount } from "@mailvanta/backend/inbox";
import { warmMailbox } from "@mailvanta/backend/mailbox";
import { after } from "next/server";
import { Icon } from "@/components/Icon";
import { EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { one } from "@/lib/mail/view";

export const metadata: Metadata = { title: "Inbox" };

/** Every connected email ID; opening one shows its whole mailbox, like Gmail or Outlook, inside MailVayu. */
export default async function Mailboxes({ searchParams }: PageProps<"/mail">) {
  const { workspace } = await requireUser();
  const q = one((await searchParams).q).trim().toLowerCase().slice(0, 100);
  const [accounts, unread] = await Promise.all([listAccounts(workspace.id), unreadCount(workspace.id).catch(() => 0)]);
  const shown = q ? accounts.filter((a) => a.email.includes(q) || a.fromName.toLowerCase().includes(q)) : accounts;
  // The first few mailboxes open in the background while this page is read, so clicking one is quick.
  after(() => Promise.all(accounts.filter((a) => a.imapHost && !a.imapError).slice(0, 3).map((a) => warmMailbox(workspace.id, a.id))));
  return (
    <section className="mail-home">
      <PageHead title="Inbox" text="Read and reply to the emails of all your email IDs together, or open one email ID."
        action={accounts.length > 0 && <div className="row">
          <Link className="btn outline" href="/accounts"><Icon name="settings" size={17} />Manage email IDs</Link>
          <Link className="btn" href="/inbox?new=1"><Icon name="write" size={17} />Compose</Link>
        </div>} />
      {!accounts.length ? (
        <section className="panel empty">
          <EmptyArt name="inbox" />
          <h2>No email IDs connected yet</h2>
          <p>Connect an email ID and its mailbox shows up here.</p>
          <Link className="btn" href="/accounts/new"><Icon name="plus" />Connect email ID</Link>
        </section>
      ) : (
        <>
          <nav className="mail-shortcuts" aria-label="Shared mail folders">
            <Link className="panel mailbox-card all" href="/inbox">
              <span className="mail-avatar" aria-hidden="true"><Icon name="mailbox" size={21} /></span>
              <span className="mailbox-who"><b>All inboxes</b><small>{unread ? `${unread.toLocaleString("en-IN")} unread` : "Incoming mail and replies"}</small></span>
              <Icon name="arrow" size={18} />
            </Link>
            <Link className="panel mailbox-card" href="/sent">
              <span className="mail-avatar" aria-hidden="true"><Icon name="sent" size={20} /></span>
              <span className="mailbox-who"><b>Sent</b><small>Sent messages and delivery status</small></span>
              <Icon name="arrow" size={18} />
            </Link>
          </nav>
          <h2 className="section-title">Email accounts ({accounts.length})</h2>
          {accounts.length > 8 && (
            <form className="mail-search mailbox-filter" role="search">
              <input name="q" defaultValue={q} placeholder={`Find one of your ${accounts.length.toLocaleString("en-IN")} email IDs`} aria-label="Find an email ID" />
              <button className="btn outline small">Find</button>
            </form>
          )}
          <div className="mailbox-grid">
            {shown.map((a) => a.imapHost ? (
              <Link key={a.id} className="panel mailbox-card" href={`/mail/${a.id}`} title={a.email}>
                <span className="mail-avatar" aria-hidden="true">{(a.fromName || a.email)[0].toUpperCase()}</span>
                <span className="mailbox-who"><b>{a.email}</b><small>{a.fromName} · {PRESETS[a.provider].label}</small>
                  {a.imapError ? <small className="error">{a.imapError}</small> : null}</span>
                <span className="link">Open <Icon name="arrow" size={16} /></span>
              </Link>
            ) : (
              <section key={a.id} className="panel mailbox-card off">
                <span className="mail-avatar" aria-hidden="true">{(a.fromName || a.email)[0].toUpperCase()}</span>
                <span className="mailbox-who"><b>{a.email}</b><small>Sending only</small></span>
                <Link className="link" href={`/accounts/${a.id}`}>Set up</Link>
              </section>
            ))}
          </div>
          {!shown.length && <p className="fine">No email ID matches “{q}”.</p>}
        </>
      )}
    </section>
  );
}
