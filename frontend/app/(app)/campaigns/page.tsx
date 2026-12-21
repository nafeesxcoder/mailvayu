import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { CampaignTable, PageHead, SampleNote } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Campaigns" };

export default async function Campaigns() {
  await requireUser();
  return (
    <>
      <PageHead title="Campaigns" text="Drafts, scheduled sends and results." action={<Link className="btn" href="/campaigns/new"><Icon name="plus" />New campaign</Link>} />
      <SampleNote />
      <section className="panel flush"><CampaignTable /></section>
    </>
  );
}
