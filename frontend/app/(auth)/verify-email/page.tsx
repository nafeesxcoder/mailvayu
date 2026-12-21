import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";

export const metadata: Metadata = { title: "Confirm email", referrer: "no-referrer", robots: { index: false } };

// Asks for a click instead of confirming on load, because mail scanners open links and would use up the token.
export default async function Page({ searchParams }: PageProps<"/verify-email">) {
  const { token } = await searchParams;
  if (typeof token !== "string") redirect("/login");
  return <AuthForm mode="verify" token={token} />;
}
