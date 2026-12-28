import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { listAccounts } from "@mailvanta/backend/accounts";
import { getConversation, listConversations, markReadOnServer, unreadCount, type Filter } from "@mailvanta/backend/inbox";
import { Done } from "@/components/contacts/ContactsNav";
import { ComposeForm } from "@/components/inbox/ComposeForm";
import { ReplyForm } from "@/components/inbox/ReplyForm";
import { Icon } from "@/components/Icon";
import { AllNav, INBOX_VIEWS } from "@/components/mail/AllNav";
import { EmptyArt } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { markLead, moveOutOfSpam, refreshInbox } from "@/lib/inbox/actions";
import { fullDate, htmlDoc, one, sizeText, when } from "@/lib/mail/view";

export const metadata: Metadata = { title: "All inboxes", referrer: "no-referrer" };

const LEADS = INBOX_VIEWS.filter((v) => v.group === "leads");
const leadLabel = Object.fromEntries(LEADS.map((v) => [v.id, v.label])) as Record<string, string>;

/**
 * All inboxes: mail from the last 30 days from every email ID, in one Gmail-style list. Opening a conversation shows
 * it full width, with lead labels and a reply box.
 */
export default async function Inbox({ searchParams }: PageProps<"/inbox">) {
  const { workspace } = await requireUser();
  const sp = await searchParams;
  const view = INBOX_VIEWS.find((v) => v.id === one(sp.f)) ?? INBOX_VIEWS[0];
  const filter: Filter = view.id;
  const accountId = one(sp.a), q = one(sp.q).slice(0, 100), selected = one(sp.c);
  const params = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(filter !== "all" && { f: filter }), ...(accountId && { a: accountId }), ...(q && { q }), ...extra });
    return `/inbox${p.size ? `?${p}` : ""}`;
  };
  const composing = one(sp.new) === "1";
  // The list isn't shown while a conversation is open, so it isn't read then.
  const [accounts, rows, convo, unread] = await Promise.all([
    listAccounts(workspace.id),
    composing || selected ? [] : listConversations(workspace.id, { filter, accountId, q }),
    !composing && selected ? getConversation(workspace.id, selected) : null,
    unreadCount(workspace.id).catch(() => 0),
  ]);
  const withImap = accounts.filter((a) => a.imapHost);
  const mailboxes = withImap.map((a) => ({ id: a.id, email: a.email }));
  const several = withImap.length > 1;

  if (composing) {
    const senders = accounts.filter((a) => a.status === "active").map((a) => ({ id: a.id, email: a.email }));
    return (
      <div className="mail-layout">
        <AllNav current="compose" accounts={mailboxes} unread={unread} />
        <main className="mail-main compose-page">
          {senders.length ? <ComposeForm accounts={senders} from={one(sp.from)} /> : (
            <div className="empty">
              <EmptyArt name="inbox" /><h1>No active email account</h1>
              <Link className="btn" href="/accounts">Manage email accounts</Link>
            </div>
          )}
        </main>
      </div>
    );
  }

  const list = params({});
  const here = params(selected ? { c: selected } : {});

  if (selected) {
    // Mark the conversation read in Gmail or Outlook too, after the page is sent.
    if (convo) after(() => markReadOnServer(workspace.id, selected).catch(() => {}));
    const latest = convo?.messages.at(-1);
    return (
      <div className="mail-layout">
        <AllNav current={filter} accounts={mailboxes} unread={unread} />
        <section className="mail-main mail-read">
          <Link className="link back" href={list}><Icon name="back" size={16} />Back to {view.title}</Link>
          <Done text={sp.done} />
          {!convo ? (
            <div className="mail-empty"><Icon name="mailbox" size={34} /><p><b>Conversation not found.</b> It may belong to an email ID that was removed.</p></div>
          ) : (
            <>
              <h1 className="mail-title">{latest?.subject || "(no subject)"}</h1>
              <p className="fine mail-with">{convo.counterpart} · with {convo.account.email}</p>
              <div className="mail-leads" role="group" aria-label="Lead status">
                {LEADS.map((v) => (
                  <form key={v.id} action={markLead}>
                    <input type="hidden" name="email" value={convo.counterpart} /><input type="hidden" name="status" value={convo.lead === v.id ? "none" : v.id} /><input type="hidden" name="back" value={here} />
                    <button className="btn outline small" aria-pressed={convo.lead === v.id}><Icon name={v.icon} size={15} />{v.label}</button>
                  </form>
                ))}
              </div>
              {convo.messages.map((m) => {
                const mine = m.folder === "sent";
                const name = mine ? `You (${m.fromEmail})` : m.fromName || m.fromEmail;
                return (
                  <article key={m.id} className={mine ? "mail-msg mine" : "mail-msg"}>
                    <div className="mail-meta">
                      <span className="mail-avatar" aria-hidden="true">{(mine ? "Y" : (m.fromName || m.fromEmail || "?")[0]).toUpperCase()}</span>
                      <div>
                        <p><b>{name}</b> {!mine && m.fromName && <span className="fine">&lt;{m.fromEmail}&gt;</span>}</p>
                        <p className="fine">{m.subject}</p>
                      </div>
                      <time className="fine" dateTime={m.sentAt.toISOString()}>{fullDate(m.sentAt)}</time>
                    </div>
                    {m.folder === "spam" && <div className="mail-empty-bar">This email is in the spam folder.<form action={moveOutOfSpam}><input type="hidden" name="id" value={m.id} /><button className="btn outline small">Not spam</button></form></div>}
                    {m.html && !mine
                      ? <iframe className="mail-html mail-frame mail-frame-short" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={htmlDoc(m.html, false)} title={`Email from ${m.fromEmail}`} />
                      : <pre className="mail-text">{m.text || "(This email has no text.)"}</pre>}
                    {m.attachments.length > 0 && (
                      <ul className="mail-files mail-file-row">{m.attachments.map((f, i) => (
                        <li key={i}><a className="mail-file" href={`/api/inbox/attachment/${m.id}/${i}`} download>
                          <Icon name="upload" size={18} /><span><b>{f.filename}</b><small>{sizeText(f.size)}</small></span></a></li>
                      ))}</ul>
                    )}
                  </article>
                );
              })}
              <div className="mail-reply"><ReplyForm conversation={`${convo.account.id}:${convo.counterpart}`} to={convo.counterpart} from={convo.account.email} /></div>
            </>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="mail-layout">
      <AllNav current={filter} accounts={mailboxes} unread={unread} />
      <section className="mail-main">
        <header className="mail-head">
          <div>
            <h1><Icon name={view.icon} size={22} />{q ? `Search: ${q}` : view.title}</h1>
            <p className="fine">{several ? `${withImap.length} email IDs` : withImap[0]?.email ?? "No inbox connected"} · last 30 days</p>
          </div>
          {withImap.length > 0 && (
            <form className="mail-search" role="search" action="/inbox">
              {filter !== "all" && <input type="hidden" name="f" value={filter} />}
              {several && (
                <select name="a" defaultValue={accountId} aria-label="Email ID">
                  <option value="">All email IDs</option>
                  {withImap.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
                </select>
              )}
              <input name="q" defaultValue={q} maxLength={100} placeholder="Search name, email or subject" aria-label="Search mail" />
              <button className="btn outline small">Search</button>
              {(q || accountId) && <Link className="link" href={filter === "all" ? "/inbox" : `/inbox?f=${filter}`}>Clear</Link>}
            </form>
          )}
          {withImap.length > 0 && <form action={refreshInbox}><input type="hidden" name="back" value={here} /><button className="btn outline small"><Icon name="refresh" size={16} />Check for new mail</button></form>}
        </header>
        <Done text={sp.done} />
        {withImap.some((a) => a.imapError) && <div className="notice bad mail-problem"><p>Couldn’t read {withImap.filter((a) => a.imapError).map((a) => a.email).join(", ")}. {withImap.find((a) => a.imapError)?.imapError}</p><Link className="btn outline small" href={`/accounts/${withImap.find((a) => a.imapError)?.id}`}>Fix this email ID</Link></div>}
        {!withImap.length ? (
          <div className="mail-empty">
            <Icon name="mailbox" size={34} />
            <p>Mail shows here for email IDs with IMAP turned on. Gmail, Google Workspace, Microsoft 365 and Zoho IDs have it set up automatically.</p>
            <Link className="btn" href="/accounts">Email IDs</Link>
          </div>
        ) : rows.length === 0 ? (
          <div className="mail-empty"><Icon name={view.icon} size={34} /><p>{q || accountId ? "Nothing matches this search." : view.empty}</p></div>
        ) : (
          <ul className="mail-rows inbox-rows">
            {rows.map((r) => (
              <li key={r.key} className={r.unread ? "unread" : undefined}>
                <Link className="mail-row-link" href={params({ c: r.key })}>
                  <span className="mail-who">{r.person_name || r.counterpart}</span>
                  <span className="mail-subject">{r.subject || "(no subject)"}{r.preview && <span className="mail-snippet"> – {r.preview}</span>}</span>
                  <span className="mail-tags">
                    {r.lead && <span className="mail-status info">{leadLabel[r.lead]}</span>}
                    {r.replied && <span className="mail-status ok">Replied</span>}
                    {several && <span className="mail-id" title={`To ${r.account_email}`}>{r.account_email}</span>}
                  </span>
                  <time dateTime={new Date(r.sent_at).toISOString()}>{when(new Date(r.sent_at))}</time>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
