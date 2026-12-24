"use server";
import * as inbox from "@mailvanta/backend/inbox";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export type ReplyState = inbox.Result & { body?: string };

/** Files picked with the paperclip; empty file inputs send one empty entry, which is left out. */
const filesOf = (form: FormData) => form.getAll("files").filter((f) => f instanceof File && f.size > 0);

const back = (form: FormData) => {
  const b = form.get("back");
  return typeof b === "string" && b.startsWith("/inbox") ? b : "/inbox";
};
function logFailure(where: string, e: unknown) {
  const err = e as { code?: string; cause?: { code?: string }; name?: string };
  console.error(`${where} failed:`, err.cause?.code ?? err.code ?? err.name ?? "unknown");
}

export async function reply(_: ReplyState, form: FormData): Promise<ReplyState> {
  const { workspace } = await requireUser();
  const body = String(form.get("body") ?? "");
  try {
    const result = await inbox.sendReply(workspace.id, String(form.get("key") ?? ""), body, filesOf(form));
    revalidatePath("/inbox");
    return result.done ? result : { ...result, body };
  } catch (e) {
    unstable_rethrow(e);
    logFailure("Reply", e);
    return { error: "Something went wrong on our side. Please try again.", body };
  }
}

export async function markLead(form: FormData) {
  const { workspace } = await requireUser();
  await inbox.setLead(workspace.id, form.get("email"), form.get("status")).catch((e) => logFailure("Lead status", e));
  revalidatePath("/inbox");
  redirect(back(form));
}

export async function moveOutOfSpam(form: FormData) {
  const { workspace } = await requireUser();
  const result: inbox.Result = await inbox.notSpam(workspace.id, form.get("id")).catch((e) => { logFailure("Not spam", e); return { error: "Something went wrong on our side." }; });
  revalidatePath("/inbox");
  redirect(`/inbox?done=${encodeURIComponent(result.error ?? result.done ?? "")}`);
}

export async function refreshInbox(form: FormData) {
  const { workspace } = await requireUser();
  const n = await inbox.syncWorkspace(workspace.id).catch((e) => { logFailure("Refresh inbox", e); return -1; });
  revalidatePath("/inbox");
  const text = n < 0 ? "Couldn’t read the mailboxes. Try again." : n ? `${n} new ${n === 1 ? "message" : "messages"}.` : "No new messages.";
  const target = new URL(back(form), "http://x");
  target.searchParams.set("done", text);
  redirect(target.pathname + target.search);
}

export async function compose(_: ReplyState & { values?: Record<string, string> }, form: FormData): Promise<ReplyState & { values?: Record<string, string> }> {
  const { workspace } = await requireUser();
  const values = Object.fromEntries(["accountId", "to", "cc", "bcc", "subject", "body"].map((k) => [k, String(form.get(k) ?? "")]));
  let key: string | undefined;
  try {
    const r = await inbox.sendNew(workspace.id, values, filesOf(form));
    if (!r.done) return { ...r, values };
    key = r.key;
  } catch (e) {
    unstable_rethrow(e);
    logFailure("Compose", e);
    return { error: "Something went wrong on our side. Please try again.", values };
  }
  revalidatePath("/inbox");
  redirect(`/inbox?c=${encodeURIComponent(key!)}&done=${encodeURIComponent("Email sent.")}`);
}
