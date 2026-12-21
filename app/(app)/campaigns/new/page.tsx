import type { Metadata } from "next";
import { Builder } from "@/components/Builder";

export const metadata: Metadata = { title: "New campaign" };

export default function NewCampaign() {
  return <Builder />;
}
