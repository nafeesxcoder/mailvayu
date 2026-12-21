"use server";
import * as admin from "@mailvanta/backend/admin";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/auth/session";

/** Every admin action checks platform admin access on the server, then returns to the page it came from. */
async function act(form: FormData, work: (viewer: admin.Viewer) => Promise<admin.Result>) {
  const user = await requirePlatformAdmin();
  let text: string;
  try {
    const r = await work({ id: user.id, email: user.email, isPlatformAdmin: user.isPlatformAdmin });
    text = r.error ?? r.done ?? "";
  } catch (e) {
    unstable_rethrow(e);
    const err = e as { code?: string; cause?: { code?: string }; name?: string };
    console.error("Admin action failed:", err.cause?.code ?? err.code ?? err.name ?? "unknown");
    text = "Something went wrong. Nothing was changed.";
  }
  revalidatePath("/admin", "layout");
  const back = form.get("back");
  const target = new URL(typeof back === "string" && back.startsWith("/admin") ? back : "/admin", "http://x");
  target.searchParams.set("done", text);
  redirect(target.pathname + target.search);
}

export async function pauseWorkspace(form: FormData) {
  await act(form, (v) => admin.setWorkspacePaused(v, form.get("id"), form.get("paused") === "true", form.get("reason")));
}
export async function setPlan(form: FormData) {
  await act(form, (v) => admin.setWorkspacePlan(v, form.get("id"), form.get("plan")));
}
export async function extendTrial(form: FormData) {
  await act(form, (v) => admin.extendTrial(v, form.get("id"), form.get("days")));
}
export async function blockUser(form: FormData) {
  await act(form, (v) => admin.setUserBlocked(v, form.get("id"), form.get("blocked") === "true"));
}
export async function makeAdmin(form: FormData) {
  await act(form, (v) => admin.setUserAdmin(v, form.get("id"), form.get("admin") === "true"));
}
export async function stopCampaign(form: FormData) {
  await act(form, (v) => admin.stopCampaign(v, form.get("id")));
}
