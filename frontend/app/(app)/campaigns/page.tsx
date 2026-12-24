import type { Metadata } from "next";
import Link from "next/link";
import { listCampaigns } from "@mailvanta/backend/campaigns";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { CampaignTable, EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { campaignStatusLabel, toRow } from "@/lib/campaigns/format";

export const metadata: Metadata = { title: "Campaigns" };
const statuses = Object.keys(campaignStatusLabel) as (keyof typeof campaignStatusLabel)[];
const pageSize = 25;

export default async function Campaigns({ searchParams }: PageProps<"/campaigns">) {
  const { workspace } = await requireUser();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const status = statuses.find((s) => s === params.status);
  const page = typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1;
  const rows = await listCampaigns(workspace.id, pageSize + 1, { q, status, offset: (page - 1) * pageSize });
  const filtered = !!(q || status || page > 1);
  const href = (p: number) => `/campaigns?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), page: String(p) })}`;
  const create = <Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>;

  return (
    <>
      <PageHead title="Campaigns" text="Edit drafts, check scheduled sends and review results." action={rows.length || filtered ? create : null} />
      <Done text={params.done} />
      {!filtered && !rows.length ? (
        <section className="panel empty">
          <EmptyArt name="campaign" />
          <h2>No campaigns yet</h2>
          <p>Choose a contact list, write your email and send it now or later.</p>
          {create}
        </section>
      ) : (
        <>
          <form className="toolbar" role="search" key={q + "/" + status}>
            <label><span className="sr">Search campaigns</span><input type="search" name="q" defaultValue={q} maxLength={120} placeholder="Campaign, subject or list" /></label>
            <label>
              <span className="sr">Campaign status</span>
              <select name="status" defaultValue={status ?? ""}>
                <option value="">All statuses</option>
                {statuses.map((s) => <option key={s} value={s}>{campaignStatusLabel[s]}</option>)}
              </select>
            </label>
            <button className="btn outline">Search</button>
            {filtered && <Link href="/campaigns" className="link">Clear</Link>}
          </form>
          <section className="panel flush">
            {rows.length ? <CampaignTable rows={rows.slice(0, pageSize).map(toRow)} /> : (
              <div className="empty"><h2>No matching campaigns</h2><Link className="link" href="/campaigns">Show all campaigns</Link></div>
            )}
            {(page > 1 || rows.length > pageSize) && (
              <div className="table-foot">
                <span className="fine">Page {page}</span>
                <nav className="row" aria-label="Campaign pages">
                  {page > 1 && <Link className="btn outline small" href={href(page - 1)}>Previous</Link>}
                  {rows.length > pageSize && <Link className="btn outline small" href={href(page + 1)}>Next</Link>}
                </nav>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
