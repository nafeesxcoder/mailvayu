import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Create account" };

export default async function Page() {
  if (await currentUser()) redirect("/dashboard");
  return <AuthForm mode="register" />;
}
