import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser, homeFor } from "@/lib/auth/session";

export const metadata: Metadata = pageMeta("/register", "Create account", "Create your MailVayu account and start a 7-day trial for ₹1. Connect your Gmail and Outlook IDs and send your first campaign today.");

export default async function Page() {
  const user = await currentUser();
  if (user) redirect(homeFor(user));
  return <AuthForm mode="register" />;
}
