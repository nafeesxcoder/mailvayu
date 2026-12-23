import type { Metadata } from "next";
import Link from "next/link";
import { listCampaigns } from "@mailvanta/backend/campaigns";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { CampaignTable, EmptyArt, PageHead } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { toRow } from "@/lib/campaigns/format";

export const metadata: Metadata = { title: "Campaigns" };

export default async function Campaigns({ searchParams }: PageProps<"/campaigns">) {
  const { workspace } = await requireUser();
  const [rows, { done }] = await Promise.all([listCampaigns(workspace.id), searchParams]);
  return (
    <>
      <PageHead art="features" title="Campaigns" text="Drafts, scheduled sends and results." action={rows.length > 0 && <Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>} />
      <Done text={done} />
      {rows.length === 0 ? (
        <section className="panel empty">
          <EmptyArt name="campaign" />
          <h2>No campaigns yet</h2>
          <p>Write an email, choose a list and the email IDs to send from. MailVayu shares the sending between them.</p>
          <Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>
        </section>
      ) : <section className="panel flush"><CampaignTable rows={rows.map(toRow)} /></section>}
    </>
  );
}
