import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readMail } from "@mailvanta/backend/mailbox";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { MailNav } from "@/components/mail/MailNav";
import { Respond } from "@/components/mail/Respond";
import { MailForwardForm, MailReplyForm, MailWorking, MoveTo } from "@/components/mail/MailClient";
import { requireUser } from "@/lib/auth/session";
import { mailAct } from "@/lib/mail/actions";
import { fullDate, htmlDoc, mailUrl, messageUrl, one, sizeText, toolsFor } from "@/lib/mail/view";

export const metadata: Metadata = { title: "Email", referrer: "no-referrer" };

const named = (a: { name: string; address: string }) => (a.name ? `${a.name} <${a.address}>` : a.address);

export default async function MailMessage({ params, searchParams }: PageProps<"/mail/[account]/[uid]">) {
  const { workspace } = await requireUser();
  const [{ account: accountId, uid }, sp] = await Promise.all([params, searchParams]);
  const data = await readMail(workspace.id, accountId, one(sp.v) || "inbox", uid);
  if (!data) notFound();
  const { view, account, message: m } = data;
  const id = account.id;
  const list = mailUrl(id, { v: view?.id });
  const images = one(sp.images) === "1";
  const here = messageUrl(id, uid, { v: view?.id, images });
  const from = m?.from[0];
  const replyTo = m ? (m.replyTo[0] ?? from) : undefined;
  const others = m ? [...m.to, ...m.cc].filter((a) => a.address !== account.email.toLowerCase() && a.address !== replyTo?.address).length : 0;
  const targets = data.views.filter((v) => !v.search && !v.gmail && v.id !== view?.id && v.role !== "drafts" && v.role !== "sent").map((v) => ({ id: v.id, label: v.label }));

  return (
    <div className="mail-layout">
      <MailNav account={{ id, email: account.email }} views={data.views} current={view?.id} unread={null} gmail={data.gmail} />
      <section className="mail-main mail-read">
        <Link className="link back" href={list}><Icon name="back" size={16} />Back to {view?.label ?? "mailbox"}</Link>
        <Done text={sp.done} />
        {typeof sp.problem === "string" && <p className="notice bad" role="alert">{sp.problem}</p>}
        {data.error && <p className="notice bad" role="alert">{data.error}</p>}
        {m && view && (
          <>
            <h1 className="mail-title">{m.subject}</h1>
            <form action={mailAct} className="mail-tools">
              <input type="hidden" name="account" value={id} />
              <input type="hidden" name="v" value={view.id} />
              <input type="hidden" name="uid" value={m.uid} />
              <input type="hidden" name="back" value={here} />
              <input type="hidden" name="list" value={list} />
              {toolsFor(view.role).filter(([a]) => a !== "read" && a !== "star" && a !== "unstar").map(([action, label, icon]) => <button key={action} className="btn outline small" name="action" value={action} title={label}><Icon name={icon} size={16} /><span className="mail-tool-label">{label}</span></button>)}
              <button className={m.starred ? "btn outline small mail-star-btn on" : "btn outline small mail-star-btn"} name="action" value={m.starred ? "unstar" : "star"} title={m.starred ? "Remove star" : "Star"}><Icon name="star" size={16} /><span className="mail-tool-label">{m.starred ? "Starred" : "Star"}</span></button>
              <MoveTo targets={targets} />
              {view.role !== "drafts" && <>
                {replyTo && <a className="btn outline small" href="#reply" title="Reply"><Icon name="reply" size={16} /><span className="mail-tool-label">Reply</span></a>}
                <a className="btn outline small" href="#forward" title="Forward"><Icon name="forward" size={16} /><span className="mail-tool-label">Forward</span></a>
              </>}
              <MailWorking />
            </form>

            <div className="mail-meta">
              <span className="mail-avatar" aria-hidden="true">{(from?.name || from?.address || "?")[0].toUpperCase()}</span>
              <div>
                <p><b>{from?.name || from?.address || "Unknown sender"}</b> {from?.name && <span className="fine">&lt;{from.address}&gt;</span>}</p>
                <p className="fine">to {m.to.map(named).join(", ") || "(no recipients)"}{m.cc.length ? ` · cc ${m.cc.map(named).join(", ")}` : ""}</p>
              </div>
              <time className="fine" dateTime={m.date.toISOString()}>{fullDate(m.date)}</time>
            </div>

            {m.tooBig ? <p className="notice">This email is too large to show here. Open it in the mail app of {account.email}.</p>
              : m.html ? (
                <>
                  {!images && /<img[^>]+src=["']?https?:/i.test(m.html) && <p className="notice mail-images">Pictures from other sites are hidden, so the sender can’t see that you opened this email. <Link className="link" href={messageUrl(id, uid, { v: view.id, images: true })}>Show pictures</Link></p>}
                  <iframe className="mail-html mail-frame" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={htmlDoc(m.html, images)} title={`Email from ${from?.address ?? "unknown sender"}`} />
                </>
              ) : <pre className="mail-text">{m.text || "(This email has no text.)"}</pre>}

            {m.attachments.length > 0 && (
              <section className="mail-files">
                <h2><Icon name="attach" size={18} />{m.attachments.length === 1 ? "1 attachment" : `${m.attachments.length} attachments`}</h2>
                <ul>{m.attachments.map((a) => (
                  <li key={a.index}><a className="mail-file" href={`/api/mail/${id}/attachment?${new URLSearchParams({ v: view.id, uid: String(m.uid), i: String(a.index) })}`} download>
                    <Icon name="upload" size={18} /><span><b>{a.filename}</b><small>{sizeText(a.size)}</small></span></a></li>
                ))}</ul>
              </section>
            )}

            {view.role !== "drafts" && (
              <Respond open={one(sp.fwd) === "1" ? "forward" : null}
                reply={replyTo && <MailReplyForm account={id} view={view.id} uid={m.uid} to={named(replyTo)} from={account.email} others={others} />}
                forward={<MailForwardForm account={id} view={view.id} uid={m.uid} from={account.email} />} />
            )}
          </>
        )}
      </section>
    </div>
  );
}
