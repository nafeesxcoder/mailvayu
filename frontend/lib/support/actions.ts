"use server";
import * as support from "@mailvanta/backend/support";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export type SupportState = { error?: string; values?: Record<string, string> };

async function asker(): Promise<support.Asker> {
  const u = await requireUser();
  return { userId: u.id, email: u.email, name: u.name, workspaceId: u.workspace.id, role: u.role };
}

/** Opens a request, then shows it. A second request to cancel goes to the one already open. */
export async function openSupport(_: SupportState, form: FormData): Promise<SupportState> {
  const values = { topic: String(form.get("topic") ?? ""), message: String(form.get("message") ?? "") };
  const r = await support.openRequest(await asker(), values);
  if (r.error && r.id) redirect(`/support/${r.id}?done=${encodeURIComponent(r.error)}`);
  if (r.error || !r.id) return { error: r.error ?? "Something went wrong. Please try again.", values };
  revalidatePath("/support");
  redirect(`/support/${r.id}?done=${encodeURIComponent(r.done ?? "Sent.")}`);
}

export async function replySupport(_: SupportState, form: FormData): Promise<SupportState> {
  const id = String(form.get("id") ?? "");
  const r = await support.replyAsCustomer(await asker(), id, form.get("message"));
  if (r.error) return { error: r.error, values: { message: String(form.get("message") ?? "") } };
  revalidatePath("/support");
  redirect(`/support/${id}?done=${encodeURIComponent(r.done ?? "Sent.")}`);
}
