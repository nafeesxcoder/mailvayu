import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listAccounts } from "@mailvanta/backend/accounts";
import { listMailbox, PAGE_SIZE } from "@mailvanta/backend/mailbox";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { MailNav } from "@/components/mail/MailNav";
import { SelectAll } from "@/components/mail/MailClient";
import { requireUser } from "@/lib/auth/session";
import { mailAct } from "@/lib/mail/actions";
import { mailUrl, messageUrl, one, toolsFor, viewIcon, when } from "@/lib/mail/view";
import "../mail.css";

export const metadata: Metadata = { title: "Mailbox" };

const EMPTY: Record<string, string> = {
  inbox: "Your inbox is empty.", starred: "No starred emails. Star an email to find it here quickly.", snoozed: "Nothing is snoozed.",
  important: "No important emails.", sent: "Nothing sent yet.", drafts: "No drafts.", spam: "No spam. Nice.", trash: "Trash is empty.",
};

export default async function Mailbox({ params, searchParams }: PageProps<"/mail/[account]">) {
  const { workspace } = await requireUser();
  const [{ account: accountId }, sp] = await Promise.all([params, searchParams]);
  const q = one(sp.q).slice(0, 200);
  const [data, accounts] = await Promise.all([listMailbox(workspace.id, accountId, one(sp.v) || "inbox", { page: one(sp.p), q }), listAccounts(workspace.id)]);
  if (!data) notFound();
  const { view, account } = data;
  const id = account.id;
  const here = mailUrl(id, { v: view?.id, p: data.page, q });
  const first = data.total ? (data.page - 1) * PAGE_SIZE + 1 : 0;
  const last = Math.min(data.total, data.page * PAGE_SIZE);
  const pager = data.total > 0 && (
    <span className="mail-pager">
      <span className="fine">{first.toLocaleString("en-IN")}–{last.toLocaleString("en-IN")} of {data.total.toLocaleString("en-IN")}</span>
      {data.page > 1 ? <Link className="btn outline small" href={mailUrl(id, { v: view?.id, p: data.page - 1, q })} aria-label="Newer"><Icon name="back" size={16} /></Link> : <span className="btn outline small" aria-disabled="true"><Icon name="back" size={16} /></span>}
      {data.page < data.pages ? <Link className="btn outline small" href={mailUrl(id, { v: view?.id, p: data.page + 1, q })} aria-label="Older"><Icon name="next" size={16} /></Link> : <span className="btn outline small" aria-disabled="true"><Icon name="next" size={16} /></span>}
    </span>
  );
  const tabs = view?.role === "inbox" && data.gmail ? data.views.filter((v) => v.id === "inbox" || v.group === "tabs") : [];

  return (
    <div className="mailbox">
      <MailNav account={{ id, email: account.email }} accounts={accounts.filter((a) => a.imapHost).map((a) => ({ id: a.id, email: a.email }))} views={data.views} current={view?.id} unread={data.unread} gmail={data.gmail} />
      <section className="mail-main">
        <header className="mail-head">
          <div>
            <h1>{view ? <><Icon name={viewIcon(view)} size={22} />{q ? `Search: ${q}` : view.label}</> : "Mailbox"}</h1>
            <p className="fine">{account.email}</p>
          </div>
          <form className="mail-search" role="search" action={`/mail/${id}`}>
            {view && view.id !== "inbox" && <input type="hidden" name="v" value={view.id} />}
            <input name="q" defaultValue={q} maxLength={200} placeholder="Search mail" aria-label="Search mail" title={data.gmail ? "Gmail search words work here too, like from:priya or has:attachment" : undefined} />
            <button className="btn outline small">Search</button>
            {q && <Link className="link" href={mailUrl(id, { v: view?.id })}>Clear</Link>}
          </form>
          <Link className="btn outline small" href={here}><Icon name="refresh" size={16} />Refresh</Link>
        </header>

        {tabs.length > 0 && (
          <nav className="mail-tabs" aria-label="Inbox tabs">
            {tabs.map((t) => <Link key={t.id} href={mailUrl(id, { v: t.id })} aria-current={view?.id === t.id ? "page" : undefined}><Icon name={t.id === "inbox" ? "mailbox" : viewIcon(t)} size={17} />{t.id === "inbox" ? "Everything" : t.label}</Link>)}
          </nav>
        )}

        <Done text={sp.done} />
        {typeof sp.problem === "string" && <p className="notice bad" role="alert">{sp.problem}</p>}
        {data.error && <p className="notice bad" role="alert">{data.error}</p>}

        {view && !data.error && (data.messages.length ? (
          <form action={mailAct} className="mail-list">
            <input type="hidden" name="account" value={id} />
            <input type="hidden" name="v" value={view.id} />
            <input type="hidden" name="back" value={here} />
            <div className="mail-tools">
              <SelectAll />
              {toolsFor(view.role).map(([action, label, icon]) => <button key={action} className="btn outline small" name="action" value={action} title={label}><Icon name={icon} size={16} /><span className="mail-tool-label">{label}</span></button>)}
              {pager}
            </div>
            <ul className="mail-rows">
              {data.messages.map((m) => (
                <li key={m.uid} className={m.seen ? undefined : "unread"}>
                  <input type="checkbox" className="mail-check" name="uid" value={m.uid} aria-label={`Select email from ${m.name}`} />
                  <button className={m.starred ? "mail-star on" : "mail-star"} name="one" value={`${m.starred ? "unstar" : "star"}:${m.uid}`} aria-label={m.starred ? "Remove star" : "Star"} title={m.starred ? "Starred" : "Not starred"}><Icon name="star" size={18} /></button>
                  {m.important && <span className="mail-imp" title="Important"><Icon name="important" size={15} /></span>}
                  <Link className="mail-row-link" href={messageUrl(id, m.uid, { v: view.id })}>
                    <span className="mail-who">{m.outgoing ? `To: ${m.name}` : m.name}</span>
                    <span className="mail-subject">{m.subject}</span>
                    {m.attachment && <span className="mail-clip" title="Has attachments"><Icon name="attach" size={16} /></span>}
                    <time dateTime={m.date.toISOString()}>{when(m.date)}</time>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mail-tools mail-tools-end">{pager}</div>
          </form>
        ) : (
          <div className="mail-empty"><Icon name={viewIcon(view)} size={34} /><p>{q ? "No emails match this search." : EMPTY[view.role] ?? "No emails here."}</p></div>
        ))}
      </section>
    </div>
  );
}
