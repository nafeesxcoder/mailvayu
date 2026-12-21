import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Log in" };

export default async function Page({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/invite?") ? sp.next : undefined;
  if (await currentUser()) redirect(next ?? "/dashboard");
  const ended = sp.ended === "1";
  return <AuthForm mode="login" next={next} notice={ended ? "You’ve been logged out because your account was used to log in somewhere else. A MailVanta account can be logged in on one device at a time." : undefined} />;
}
