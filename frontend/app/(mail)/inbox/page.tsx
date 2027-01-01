import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { listAccounts } from "@mailvanta/backend/accounts";
import { getConversation, INBOX_PAGE_SIZE, listConversations, markReadOnServer, unreadCount, type Filter } from "@mailvanta/backend/inbox";
import { Done } from "@/components/contacts/ContactsNav";
import { ComposeForm } from "@/components/inbox/ComposeForm";
import { ForwardForm } from "@/components/inbox/ForwardForm";
import { ReplyForm } from "@/components/inbox/ReplyForm";
import { Icon } from "@/components/Icon";
import { AllNav, INBOX_VIEWS } from "@/components/mail/AllNav";
import { MailWorking, SelectAll } from "@/components/mail/MailClient";
import { Respond } from "@/components/mail/Respond";
import { EmptyArt } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { actOnConversations, markLead, moveOutOfSpam, refreshInbox } from "@/lib/inbox/actions";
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
  const pageNo = Math.max(1, Math.floor(Number(one(sp.p)) || 1));
  const params = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(filter !== "all" && { f: filter }), ...(accountId && { a: accountId }), ...(q && { q }), ...extra });
    return `/inbox${p.size ? `?${p}` : ""}`;
  };
  const composing = one(sp.new) === "1";
  // The list isn't shown while a conversation is open, so it isn't read then.
  const [accounts, listed, convo, unread] = await Promise.all([
    listAccounts(workspace.id),
    composing || selected ? { rows: [], total: 0, page: 1, pages: 1 } : listConversations(workspace.id, { filter, accountId, q, page: pageNo }),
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

  const { rows } = listed;
  const list = params(listed.page > 1 ? { p: String(listed.page) } : {});
  const here = selected ? params({ c: selected }) : list;

  if (selected) {
    // Mark the conversation read in Gmail or Outlook too, after the page is sent.
    if (convo) after(() => markReadOnServer(workspace.id, selected).catch(() => {}));
    const latest = convo?.messages.at(-1);
    const received = convo?.messages.filter((m) => m.folder !== "sent") ?? [];
    // The email Forward sends: the one picked with its own Forward link, or else the newest.
    const toForward = convo?.messages.find((m) => m.id === one(sp.fwd)) ?? latest;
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
              <form action={actOnConversations} className="mail-tools">
                <input type="hidden" name="key" value={selected} />
                <input type="hidden" name="back" value={here} />
                <input type="hidden" name="list" value="1" />
                {received.length > 0 && <a className="btn outline small" href="#reply" title="Reply"><Icon name="reply" size={16} /><span className="mail-tool-label">Reply</span></a>}
                <a className="btn outline small" href="#forward" title="Forward"><Icon name="forward" size={16} /><span className="mail-tool-label">Forward</span></a>
                {received.some((m) => m.folder === "inbox") && <button className="btn outline small" name="action" value="archive" title="Archive"><Icon name="archive" size={16} /><span className="mail-tool-label">Archive</span></button>}
                <button className="btn outline small" name="action" value="trash" title="Delete"><Icon name="trash" size={16} /><span className="mail-tool-label">Delete</span></button>
                {received.length > 0 && <button className="btn outline small" name="action" value="unread" title="Mark as unread"><Icon name="eye" size={16} /><span className="mail-tool-label">Mark as unread</span></button>}
                <MailWorking />
              </form>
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
                      <span className="mail-msg-side">
                        <time className="fine" dateTime={m.sentAt.toISOString()}>{fullDate(m.sentAt)}</time>
                        <Link className="mail-msg-forward" href={`${params({ c: selected, fwd: m.id })}#forward`} title="Forward this email" aria-label={`Forward the email of ${fullDate(m.sentAt)}`}><Icon name="forward" size={16} /></Link>
                      </span>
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
              <div className="mail-reply">
                <Respond open={one(sp.fwd) ? "forward" : null}
                  reply={received.length > 0 && <ReplyForm conversation={`${convo.account.id}:${convo.counterpart}`} to={convo.counterpart} from={convo.account.email} />}
                  forward={toForward && <ForwardForm key={toForward.id} conversation={`${convo.account.id}:${convo.counterpart}`} id={toForward.id} subject={toForward.subject} from={convo.account.email} />} />
              </div>
            </>
          )}
        </section>
      </div>
    );
  }

  const firstRow = listed.total ? (listed.page - 1) * INBOX_PAGE_SIZE + 1 : 0;
  const lastRow = Math.min(listed.total, listed.page * INBOX_PAGE_SIZE);
  const pageLink = (n: number) => params(n > 1 ? { p: String(n) } : {});
  const pager = listed.total > 0 && (
    <span className="mail-pager">
      <span className="fine">{firstRow.toLocaleString("en-IN")}–{lastRow.toLocaleString("en-IN")} of {listed.total.toLocaleString("en-IN")}</span>
      {listed.page > 1 ? <Link className="btn outline small" href={pageLink(listed.page - 1)} aria-label="Newer"><Icon name="back" size={16} /></Link> : <span className="btn outline small" aria-disabled="true"><Icon name="back" size={16} /></span>}
      {listed.page < listed.pages ? <Link className="btn outline small" href={pageLink(listed.page + 1)} aria-label="Older"><Icon name="next" size={16} /></Link> : <span className="btn outline small" aria-disabled="true"><Icon name="next" size={16} /></span>}
    </span>
  );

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
          <form action={actOnConversations} className="mail-list">
            <input type="hidden" name="back" value={here} />
            <div className="mail-tools">
              <SelectAll name="key" />
              {/* Like Gmail, the actions show once a conversation is ticked. */}
              <button className="btn outline small mail-act" name="action" value="read" title="Mark as read"><Icon name="check" size={16} /><span className="mail-tool-label">Mark as read</span></button>
              <button className="btn outline small mail-act" name="action" value="unread" title="Mark as unread"><Icon name="eye" size={16} /><span className="mail-tool-label">Mark as unread</span></button>
              {filter !== "spam" && <button className="btn outline small mail-act" name="action" value="archive" title="Archive"><Icon name="archive" size={16} /><span className="mail-tool-label">Archive</span></button>}
              <button className="btn outline small mail-act" name="action" value="trash" title="Delete"><Icon name="trash" size={16} /><span className="mail-tool-label">Delete</span></button>
              <span className="mail-hint fine">Tick conversations to mark, archive or delete them</span>
              <MailWorking />
              {pager}
            </div>
            <ul className="mail-rows inbox-rows">
              {rows.map((r) => (
                <li key={r.key} className={r.unread ? "unread" : undefined}>
                  <input type="checkbox" className="mail-check" name="key" value={r.key} aria-label={`Select conversation with ${r.person_name || r.counterpart}`} />
                  <Link className="mail-row-link" href={params({ c: r.key })}>
                    <span className="mail-who">{r.person_name || r.counterpart}{r.total > 1 && <span className="mail-count"> {r.total}</span>}</span>
                    <span className="mail-subject">{r.subject || "(no subject)"}{r.preview && <span className="mail-snippet"> – {r.preview}</span>}</span>
                    <span className="mail-tags">
                      {r.lead && <span className="mail-status info">{leadLabel[r.lead]}</span>}
                      {r.replied && <span className="mail-status ok">Replied</span>}
                      {several && <span className="mail-id" title={`To ${r.account_email}`}>{r.account_email}</span>}
                    </span>
                    <time dateTime={new Date(r.sent_at).toISOString()}>{when(new Date(r.sent_at))}</time>
                  </Link>
                  {/* Gmail's quick buttons on the row under the mouse. */}
                  <span className="mail-hover">
                    {filter !== "spam" && <button name="one" value={`archive|${r.key}`} title="Archive" aria-label={`Archive conversation with ${r.counterpart}`}><Icon name="archive" size={17} /></button>}
                    <button name="one" value={`trash|${r.key}`} title="Delete" aria-label={`Delete conversation with ${r.counterpart}`}><Icon name="trash" size={17} /></button>
                    <button name="one" value={`${r.unread ? "read" : "unread"}|${r.key}`} title={r.unread ? "Mark as read" : "Mark as unread"} aria-label={r.unread ? `Mark conversation with ${r.counterpart} as read` : `Mark conversation with ${r.counterpart} as unread`}><Icon name={r.unread ? "check" : "eye"} size={17} /></button>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mail-tools mail-tools-end">{pager}</div>
          </form>
        )}
      </section>
    </div>
  );
}
