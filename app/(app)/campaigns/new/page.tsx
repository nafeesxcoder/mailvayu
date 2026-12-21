import type { Metadata } from "next";
import { Builder } from "@/components/Builder";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "New campaign" };

export default async function NewCampaign() {
  await requireUser();
  return <Builder />;
}
