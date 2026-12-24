import type { Metadata } from "next";
import Link from "next/link";
import { listAccounts } from "@mailvanta/backend/accounts";
import { unreadCount } from "@mailvanta/backend/inbox";
import { listSent } from "@mailvanta/backend/sent";
import { Icon } from "@/components/Icon";
import { AllNav } from "@/components/mail/AllNav";
import { Badge } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sent" };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(d);
const SHOW = [["", "All"], ["yes", "Replied"], ["no", "No reply yet"]] as const;

/** Everything this workspace sent: campaign emails, replies and new emails, and whether each person replied. */
export default async function Sent({ searchParams }: PageProps<"/sent">) {
  const { workspace } = await requireUser();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100), accountId = one(sp.a), campaignId = one(sp.c), page = Number(one(sp.page)) || 1;
  const reply = SHOW.some(([v]) => v === one(sp.r)) ? one(sp.r) : "";
  const [{ rows, hasMore }, accounts, unread] = await Promise.all([
    listSent(workspace.id, { q, accountId, campaignId, page, replied: reply === "yes" ? true : reply === "no" ? false : undefined }), listAccounts(workspace.id), unreadCount(workspace.id).catch(() => 0),
  ]);
  const keep = { ...(q && { q }), ...(accountId && { a: accountId }), ...(campaignId && { c: campaignId }) };
  const link = (extra: Record<string, string>) => `/sent?${new URLSearchParams({ ...keep, ...(reply && { r: reply }), ...extra })}`;
  const filtered = Boolean(q || accountId || reply || campaignId);
  return (
    <div className="mail-layout">
      <AllNav current="sent" accounts={accounts.filter((a) => a.imapHost).map((a) => ({ id: a.id, email: a.email }))} unread={unread} />
      <section className="mail-main">
        <header className="mail-head">
          <div><h1><Icon name="sent" size={22} />Sent</h1><p className="fine">Track sent messages and replies across accounts.</p></div>
        </header>
        <nav className="tabs" aria-label="Show">{SHOW.map(([v, label]) => <Link key={label} href={`/sent?${new URLSearchParams({ ...keep, ...(v && { r: v }) })}`} aria-current={reply === v ? "page" : undefined}>{label}</Link>)}</nav>
        {campaignId && <p className="notice">Showing one campaign{rows[0]?.campaign ? `: ${rows[0].campaign}` : ""}. <Link className="link" href={reply ? `/sent?r=${reply}` : "/sent"}>Show everything sent</Link></p>}
        <form className="toolbar" role="search">
          {reply && <input type="hidden" name="r" value={reply} />}
          {campaignId && <input type="hidden" name="c" value={campaignId} />}
          <label><span className="sr">Search</span><input type="search" name="q" defaultValue={q} placeholder="Recipient, subject or campaign" /></label>
          <label><span className="sr">Email ID</span><select name="a" defaultValue={accountId}><option value="">All email IDs</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}</select></label>
          <button className="btn outline">Search</button>
          {filtered && <Link className="link" href="/sent">Clear</Link>}
        </form>
        {rows.length === 0 ? (
          <div className="mail-empty"><Icon name="sent" size={34} /><p>{filtered ? "Nothing matches. Try another search." : "Nothing sent yet. Emails from your campaigns and mailboxes show here once they go out."}</p></div>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Sent emails"><table className="records sent-records">
            <thead><tr><th>To</th><th>Subject</th><th>From</th><th>Reply</th><th>What happened</th><th>Sent</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={`${r.kind}-${r.id}`}>
                <td className="record-name"><Link className="row-link" href={`/sent/${r.kind}/${r.id}`}><strong>{r.to}</strong>{r.campaign && <small>Campaign: {r.campaign}</small>}{r.kind === "direct" && <small>From a mailbox</small>}</Link></td>
                <td className="sent-subject" data-label="Subject">{r.subject || "(no subject)"}</td>
                <td className="sent-from" data-label="From">{r.from}</td>
                <td data-label="Reply">{r.replied ? <Badge>Replied</Badge> : r.failed || r.bounced ? <span className="fine">—</span> : <Badge>No reply yet</Badge>}</td>
                <td data-label="What happened"><div className="row">
                  {r.failed ? <Badge>Failed</Badge> : r.bounced ? <Badge>Bounced</Badge> : <Badge>Sent</Badge>}
                  {r.opened && <Badge>Opened</Badge>}{r.clicked && <Badge>Clicked</Badge>}{r.unsubscribed && <Badge>Unsubscribed</Badge>}
                </div></td>
                <td data-label="Sent">{when(r.sentAt)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {(page > 1 || hasMore) && <div className="table-foot"><span className="fine">Page {page}</span><nav className="row">{page > 1 && <Link className="btn outline small" href={link({ page: String(page - 1) })}>Previous</Link>}{hasMore && <Link className="btn outline small" href={link({ page: String(page + 1) })}>Next</Link>}</nav></div>}
      </section>
    </div>
  );
}
