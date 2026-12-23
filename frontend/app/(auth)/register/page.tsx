import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser, homeFor } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Create account" };

export default async function Page() {
  const user = await currentUser();
  if (user) redirect(homeFor(user));
  return <AuthForm mode="register" />;
}
