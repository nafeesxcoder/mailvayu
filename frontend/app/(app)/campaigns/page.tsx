import type { Metadata } from "next";
import Link from "next/link";
import { listCampaigns } from "@mailvanta/backend/campaigns";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { CampaignTable, EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { campaignStatusLabel, toRow } from "@/lib/campaigns/format";

export const metadata: Metadata = { title: "Send emails" };
const pageSize = 25;
/** Emails still going out, now or later. They stay here so they can be paused or changed; finished ones don't show. */
const PENDING = ["sending", "paused", "scheduled"] as const;
type Shown = "draft" | (typeof PENDING)[number];

export default async function SendEmails({ searchParams }: PageProps<"/campaigns">) {
  const { workspace } = await requireUser();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  // A link can ask for one status, such as the dashboard's "View scheduled emails".
  const only = (["draft", ...PENDING] as Shown[]).find((s) => s === params.status);
  const page = typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1;
  const showDrafts = !only || only === "draft";
  const [drafts, pending] = await Promise.all([
    showDrafts ? listCampaigns(workspace.id, pageSize + 1, { q, status: "draft", offset: (page - 1) * pageSize }) : [],
    only === "draft" || page > 1 ? [] : listCampaigns(workspace.id, 100, { q, ...(only ? { status: only } : { statuses: [...PENDING] }) }),
  ]);
  const filtered = !!(q || only || page > 1);
  const href = (p: number) => `/campaigns?${new URLSearchParams({ ...(q && { q }), ...(only && { status: only }), page: String(p) })}`;
  const create = <Link className="btn" href="/campaigns/new"><Icon name="plus" />Write new email</Link>;

  return (
    <>
      <PageHead title="Send emails" text="Write an email once and send it to a contact list from your email IDs. Drafts you save stay here until you send them." action={drafts.length || pending.length || filtered ? create : null} />
      <Done text={params.done} />
      {!filtered && !drafts.length && !pending.length ? (
        <section className="panel empty">
          <EmptyArt name="campaign" />
          <h2>No drafts yet</h2>
          <p>Choose a contact list, write your email and send it now or later. Save a draft to finish it another time.</p>
          {create}
        </section>
      ) : (
        <>
          <form className="toolbar" role="search" key={q + "/" + only}>
            {only && <input type="hidden" name="status" value={only} />}
            <label><span className="sr">Search emails</span><input type="search" name="q" defaultValue={q} maxLength={120} placeholder="Name, subject or list" /></label>
            <button className="btn outline">Search</button>
            {filtered && <Link href="/campaigns" className="link">Clear</Link>}
          </form>
          {pending.length > 0 && (
            <section className="panel flush">
              <div className="panel-heading"><h2>{only ? campaignStatusLabel[only] : "Sending and scheduled"}</h2></div>
              <CampaignTable rows={pending.map(toRow)} />
            </section>
          )}
          {only && only !== "draft" && !pending.length && (
            <section className="panel empty"><h2>Nothing {campaignStatusLabel[only].toLowerCase()}</h2><Link className="link" href="/campaigns">Show drafts</Link></section>
          )}
          {showDrafts && (
            <section className="panel flush">
              <div className="panel-heading"><h2>Drafts</h2></div>
              {drafts.length ? <CampaignTable rows={drafts.slice(0, pageSize).map(toRow)} /> : (
                <div className="empty"><h2>{q ? "No matching drafts" : "No drafts"}</h2>{q ? <Link className="link" href="/campaigns">Show all drafts</Link> : <p>Drafts you save appear here.</p>}</div>
              )}
              {(page > 1 || drafts.length > pageSize) && (
                <div className="table-foot">
                  <span className="fine">Page {page}</span>
                  <nav className="row" aria-label="Draft pages">
                    {page > 1 && <Link className="btn outline small" href={href(page - 1)}>Previous</Link>}
                    {drafts.length > pageSize && <Link className="btn outline small" href={href(page + 1)}>Next</Link>}
                  </nav>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
