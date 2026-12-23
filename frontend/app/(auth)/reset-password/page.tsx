import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResetCodeForm } from "@/components/ResetCodeForm";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer", robots: { index: false } };

// Reached from "Forgot password?". Old ?token= links from before codes go back to the start.
export default async function Page({ searchParams }: PageProps<"/reset-password">) {
  const { email } = await searchParams;
  if (typeof email !== "string" || !email.includes("@") || email.length > 254) redirect("/forgot-password");
  return <ResetCodeForm email={email} />;
}
