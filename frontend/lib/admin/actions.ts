"use server";
import * as admin from "@mailvanta/backend/admin";
import * as support from "@mailvanta/backend/support";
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
export async function giveFreePlan(form: FormData) {
  await act(form, (v) => admin.giveFreePlan(v, form.get("workspaceId") ?? form.get("id"), form.get("plan")));
}
export async function removeFreePlan(form: FormData) {
  await act(form, (v) => admin.removeFreePlan(v, form.get("workspaceId") ?? form.get("id")));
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
export async function addAdmin(form: FormData) { await act(form, (v) => admin.addAdmin(v, form.get("email"))); }
export async function savePromoCode(form: FormData) { await act(form, (v) => admin.savePromoCode(v, form.get("code"), form.get("percentOff"), form.get("days"))); }
export async function setPromoActive(form: FormData) { await act(form, (v) => admin.setPromoActive(v, form.get("code"), form.get("active") === "true")); }
export async function deletePromoCode(form: FormData) { await act(form, (v) => admin.deletePromoCode(v, form.get("code"))); }
export async function supportReply(form: FormData) { await act(form, (v) => support.replyAsStaff(v, form.get("id"), form.get("message"), form.get("close") === "on")); }
export async function supportOpen(form: FormData) { await act(form, (v) => support.setRequestOpen(v, form.get("id"), form.get("open") === "true")); }
export async function supportCancel(form: FormData) { await act(form, (v) => support.cancelForRequest(v, form.get("id"), form.get("refund") === "true")); }
export async function stopCampaign(form: FormData) {
  await act(form, (v) => admin.stopCampaign(v, form.get("id")));
}

export async function sendReset(form: FormData) { await act(form, (v) => admin.sendPasswordReset(v, form.get("id"))); }
export async function confirmUserEmail(form: FormData) { await act(form, (v) => admin.confirmEmail(v, form.get("id"))); }
export async function logoutUser(form: FormData) { await act(form, (v) => admin.logOutEverywhere(v, form.get("id"))); }
export async function transferOwner(form: FormData) { await act(form, (v) => admin.transferOwnership(v, form.get("id"), form.get("userId"))); }
export async function pauseEmailId(form: FormData) { await act(form, (v) => admin.setAccountPaused(v, form.get("accountId"), form.get("paused") === "true")); }
export async function addNote(form: FormData) { await act(form, (v) => admin.addNote(v, form.get("targetType"), form.get("targetId"), form.get("note"))); }
export async function markMessage(form: FormData) { await act(form, (v) => admin.setMessageHandled(v, form.get("id"), form.get("handled") === "true")); }

/** Deleting returns to the list, since the page it came from no longer exists. */
export async function deleteUser(form: FormData) {
  form.set("back", "/admin/users");
  await act(form, async (v) => {
    const r = await admin.deleteUser(v, form.get("id"), form.get("confirm"));
    if (r.error) form.set("back", `/admin/users/${form.get("id")}`);
    return r;
  });
}
export async function deleteWs(form: FormData) {
  form.set("back", "/admin/workspaces");
  await act(form, async (v) => {
    const r = await admin.deleteWorkspace(v, form.get("id"), form.get("confirm"));
    if (r.error) form.set("back", `/admin/workspaces/${form.get("id")}`);
    return r;
  });
}

/* System */
export async function saveSystem(form: FormData) {
  const input = Object.fromEntries([...form.entries()].filter(([k, v]) => typeof v === "string" && !k.startsWith("$") && k !== "back"));
  await act(form, (v) => admin.updateSystem(v, input));
}
export async function pauseSending(form: FormData) { await act(form, (v) => admin.pauseAllSending(v, form.get("paused") === "true")); }
export async function cleanUpNow(form: FormData) { await act(form, (v) => admin.cleanUpNow(v)); }
