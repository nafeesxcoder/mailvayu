import type { Metadata } from "next";
import Link from "next/link";
import { listAccounts } from "@mailvanta/backend/accounts";
import { getConversation, listConversations, markReadOnServer, type Filter } from "@mailvanta/backend/inbox";
import { after } from "next/server";
import { ComposeForm } from "@/components/inbox/ComposeForm";
import { Done } from "@/components/contacts/ContactsNav";
import { ReplyForm } from "@/components/inbox/ReplyForm";
import { Icon } from "@/components/Icon";
import { Badge, EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { markLead, moveOutOfSpam, refreshInbox } from "@/lib/inbox/actions";

export const metadata: Metadata = { title: "Inbox" };

const FILTERS: [Filter, string][] = [["all", "All"], ["unread", "Unread"], ["replies", "Campaign replies"], ["interested", "Interested"], ["meeting", "Meeting booked"], ["not_now", "Not now"], ["not_interested", "Not interested"], ["spam", "Spam"]];
const LEADS = [["interested", "Interested"], ["meeting", "Meeting booked"], ["not_now", "Not now"], ["not_interested", "Not interested"]] as const;
const leadLabel = Object.fromEntries(LEADS) as Record<string, string>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const when = (d: Date) => {
  const sameDay = new Date().toDateString() === d.toDateString();
  return new Intl.DateTimeFormat("en-GB", sameDay ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }).format(d);
};

/** Received HTML is shown in a sandbox with scripts, forms and remote content blocked. */
function htmlDoc(html: string) {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: cid:; style-src 'unsafe-inline'"><base target="_blank"><style>body{font:15px/1.6 system-ui,sans-serif;color:#0f172a;margin:0;overflow-wrap:anywhere}img{max-width:100%}</style>${html}`;
}

export default async function Inbox({ searchParams }: PageProps<"/inbox">) {
  const { workspace } = await requireUser();
  const sp = await searchParams;
  const filter = (FILTERS.find(([f]) => f === one(sp.f))?.[0] ?? "all") as Filter;
  const accountId = one(sp.a), q = one(sp.q).slice(0, 100), selected = one(sp.c);
  const params = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(filter !== "all" && { f: filter }), ...(accountId && { a: accountId }), ...(q && { q }), ...extra });
    return `/inbox${p.size ? `?${p}` : ""}`;
  };
  const [accounts, rows, convo] = await Promise.all([
    listAccounts(workspace.id), listConversations(workspace.id, { filter, accountId, q }), selected ? getConversation(workspace.id, selected) : null,
  ]);
  const withImap = accounts.filter((a) => a.imapHost);
  const composing = one(sp.new) === "1";
  // Mark the conversation read in Gmail or Outlook too, after the page is sent.
  if (convo && selected) after(() => markReadOnServer(workspace.id, selected).catch(() => {}));
  const here = params(selected ? { c: selected } : {});

  return (
    <>
      <PageHead art="contact" title="Inbox" text="Replies and other mail from all your email IDs in one place."
        action={withImap.length ? <div className="row"><form action={refreshInbox}><input type="hidden" name="back" value={here} /><button className="btn outline"><Icon name="refresh" size={17} />Check for new mail</button></form><Link className="btn" href={params({ new: "1" })}><Icon name="write" size={18} />New email</Link></div> : undefined} />
      <Done text={sp.done} />
      {withImap.some((a) => a.imapError) && <p className="notice bad">Couldn’t read {withImap.filter((a) => a.imapError).map((a) => a.email).join(", ")}. {withImap.find((a) => a.imapError)?.imapError}</p>}
      {!withImap.length ? (
        <section className="panel empty">
          <EmptyArt name="inbox" />
          <h2>No inbox connected yet</h2>
          <p>Replies show here for email IDs that have IMAP turned on. Gmail, Google Workspace, Microsoft 365 and Zoho IDs have it set up automatically.</p>
          <Link className="btn" href="/accounts">Email accounts</Link>
        </section>
      ) : (
        <>
          <nav className="tabs" aria-label="Inbox filters">{FILTERS.map(([f, label]) => <Link key={f} href={`/inbox?${new URLSearchParams({ ...(f !== "all" && { f }), ...(accountId && { a: accountId }) })}`} aria-current={f === filter ? "page" : undefined}>{label}</Link>)}</nav>
          <form className="toolbar" role="search">
            {filter !== "all" && <input type="hidden" name="f" value={filter} />}
            <label><span className="sr">Search</span><input type="search" name="q" defaultValue={q} placeholder="Name, email or subject" /></label>
            <label><span className="sr">Email ID</span><select name="a" defaultValue={accountId}><option value="">All email IDs</option>{withImap.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}</select></label>
            <button className="btn outline">Search</button>
          </form>
          <div className="mailbox">
            <section className="panel flush threads" aria-label="Conversations">
              {rows.length === 0 ? <div className="empty"><EmptyArt name="inbox" /><h2>{filter === "spam" ? "No spam" : "Nothing here"}</h2><p>{filter === "all" && !q ? "New mail from the last 30 days appears here a few minutes after it arrives." : "Try another filter or search."}</p></div> : (
                <ul>{rows.map((r) => (
                  <li key={r.key} aria-current={r.key === selected ? "true" : undefined} className={r.unread ? "unread" : undefined}>
                    <Link href={params({ c: r.key })}>
                      <span className="between"><b>{r.person_name || r.counterpart}</b><small>{when(new Date(r.sent_at))}</small></span>
                      <span className="subject">{r.subject || "(no subject)"}</span>
                      <span className="snippet">{r.preview}</span>
                      <span className="tags">{r.lead && <Badge>{leadLabel[r.lead]}</Badge>}{r.replied && <Badge>Replied</Badge>}<small>to {r.account_email}</small></span>
                    </Link>
                  </li>
                ))}</ul>
              )}
            </section>
            <section className="panel thread" aria-label="Conversation">
              {composing ? <ComposeForm accounts={accounts.filter((a) => a.status === "active").map((a) => ({ id: a.id, email: a.email }))} from={one(sp.from)} /> : !convo ? <div className="empty"><EmptyArt name="campaign" /><h2>{selected ? "Conversation not found" : "Choose a conversation"}</h2><p>{selected ? "It may belong to an email ID that was removed." : "Select a message to read it and reply."}</p></div> : (
                <>
                  <header className="between">
                    <div><h2>{convo.messages.find((m) => m.folder !== "sent")?.fromName || convo.counterpart}</h2><p className="fine">{convo.counterpart} · with {convo.account.email}</p></div>
                    {convo.lead && <Badge>{leadLabel[convo.lead]}</Badge>}
                  </header>
                  <div className="leads" role="group" aria-label="Lead status">
                    {LEADS.map(([value, label]) => (
                      <form key={value} action={markLead}>
                        <input type="hidden" name="email" value={convo.counterpart} /><input type="hidden" name="status" value={convo.lead === value ? "none" : value} /><input type="hidden" name="back" value={here} />
                        <button className="btn outline small" aria-pressed={convo.lead === value}>{label}</button>
                      </form>
                    ))}
                  </div>
                  {convo.messages.map((m) => (
                    <article key={m.id} className={m.folder === "sent" ? "message mine" : "message"}>
                      <header className="between"><span><b>{m.folder === "sent" ? `You (${m.fromEmail})` : m.fromName || m.fromEmail}</b> <span className="fine">{m.subject}</span></span>
                        <small>{new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(m.sentAt)}</small></header>
                      {m.folder === "spam" && <div className="row spam"><span className="fine">In the spam folder.</span><form action={moveOutOfSpam}><input type="hidden" name="id" value={m.id} /><button className="btn outline small">Not spam</button></form></div>}
                      {m.html && m.folder !== "sent"
                        ? <iframe className="mail-html" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={htmlDoc(m.html)} title={`Email from ${m.fromEmail}`} />
                        : <p className="mail-text">{m.text}</p>}
                      {m.attachments.length > 0 && <ul className="files">{m.attachments.map((f, i) => (
                        <li key={i}><a className="link" href={`/api/inbox/attachment/${m.id}/${i}`} download>{f.filename}</a> <small className="fine">{f.size > 1048576 ? `${(f.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`}</small></li>
                      ))}</ul>}
                    </article>
                  ))}
                  <ReplyForm conversation={`${convo.account.id}:${convo.counterpart}`} to={convo.counterpart} from={convo.account.email} />
                </>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
