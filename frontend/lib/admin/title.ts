import type { Metadata } from "next";
import { currentUser } from "@/lib/auth/session";

/** The tab title for an admin page; everyone else gets the not-found title the page itself shows. */
export async function adminTitle(name: string): Promise<Metadata> {
  const user = await currentUser();
  return { title: user?.isPlatformAdmin ? name : "This page doesn’t exist" };
}
