import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { CampaignTable, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Campaigns" };

export default function Campaigns() {
  return (
    <>
      <PageHead title="Campaigns" text="Drafts, scheduled sends and results." action={<Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>} />
      <section className="panel flush"><CampaignTable /></section>
    </>
  );
}
