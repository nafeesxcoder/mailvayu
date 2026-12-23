import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VerifyCodeForm } from "@/components/VerifyCodeForm";

export const metadata: Metadata = { title: "Confirm email", referrer: "no-referrer", robots: { index: false } };

// Reached after sign-up, or after logging in before confirming. Old ?token= links from before codes go to login,
// which sends a fresh code.
export default async function Page({ searchParams }: PageProps<"/verify-email">) {
  const { email, next } = await searchParams;
  if (typeof email !== "string" || !email.includes("@") || email.length > 254) redirect("/login");
  return <VerifyCodeForm email={email} next={typeof next === "string" ? next : undefined} />;
}
