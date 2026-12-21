import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Log in" };

export default async function Page() {
  if (await currentUser()) redirect("/dashboard");
  return <AuthForm mode="login" />;
}
