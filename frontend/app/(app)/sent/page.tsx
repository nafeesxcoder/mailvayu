import type { Metadata } from "next";
import Link from "next/link";
import { listAccounts } from "@mailvanta/backend/accounts";
import { listSent } from "@mailvanta/backend/sent";
import { Badge, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sent" };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(d);

/** Everything this workspace sent: campaign emails, replies and new emails. */
export default async function Sent({ searchParams }: PageProps<"/sent">) {
  const { workspace } = await requireUser();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100), accountId = one(sp.a), page = Number(one(sp.page)) || 1;
  const [{ rows, hasMore }, accounts] = await Promise.all([listSent(workspace.id, { q, accountId, page }), listAccounts(workspace.id)]);
  const link = (p: number) => `/sent?${new URLSearchParams({ ...(q && { q }), ...(accountId && { a: accountId }), page: String(p) })}`;
  return (
    <>
      <PageHead art="features" title="Sent" text="Every email sent from your email IDs: campaigns, replies and new emails." />
      <form className="toolbar" role="search">
        <label><span className="sr">Search</span><input type="search" name="q" defaultValue={q} placeholder="Search by recipient, subject or campaign" /></label>
        <label><span className="sr">Email ID</span><select name="a" defaultValue={accountId}><option value="">All email IDs</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}</select></label>
        <button className="btn outline">Search</button>
        {(q || accountId) && <Link className="link" href="/sent">Clear</Link>}
      </form>
      <section className="panel flush">
        {rows.length === 0 ? (
          <div className="empty"><h2>{q || accountId ? "Nothing matches" : "Nothing sent yet"}</h2><p>{q || accountId ? "Try another search." : "Emails from your campaigns and inbox show here once they go out."}</p></div>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Sent emails"><table className="records">
            <thead><tr><th>To</th><th>Subject</th><th>From</th><th>What happened</th><th>Sent</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={`${r.kind}-${r.id}`}>
                <td className="record-name"><Link className="row-link" href={`/sent/${r.kind}/${r.id}`}><strong>{r.to}</strong>{r.campaign && <small>Campaign: {r.campaign}</small>}{r.kind === "direct" && <small>From the inbox</small>}</Link></td>
                <td data-label="Subject">{r.subject || "(no subject)"}</td>
                <td data-label="From">{r.from}</td>
                <td data-label="What happened"><div className="row">
                  {r.failed ? <Badge>Failed</Badge> : r.bounced ? <Badge>Bounced</Badge> : <Badge>Sent</Badge>}
                  {r.opened && <Badge>Opened</Badge>}{r.clicked && <Badge>Clicked</Badge>}{r.replied && <Badge>Replied</Badge>}{r.unsubscribed && <Badge>Unsubscribed</Badge>}
                </div></td>
                <td data-label="Sent">{when(r.sentAt)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {(page > 1 || hasMore) && <div className="table-foot"><span className="fine">Page {page}</span><nav className="row">{page > 1 && <Link className="btn outline small" href={link(page - 1)}>Previous</Link>}{hasMore && <Link className="btn outline small" href={link(page + 1)}>Next</Link>}</nav></div>}
      </section>
    </>
  );
}
