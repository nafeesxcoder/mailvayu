import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser, homeFor } from "@/lib/auth/session";

export const metadata: Metadata = pageMeta("/login", "Log in", "Sign in to your MailVayu account to run email campaigns, manage your email IDs and answer replies.");

export default async function Page({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/invite?") ? sp.next : undefined;
  const user = await currentUser();
  if (user) redirect(next ?? homeFor(user));
  const ended = sp.ended === "1";
  return <AuthForm mode="login" next={next} notice={ended ? "You’ve been logged out because your account was used to log in somewhere else. A MailVayu account can be logged in on one device at a time." : undefined} />;
}
