"use server";
import * as inbox from "@mailvanta/backend/inbox";
import * as mailbox from "@mailvanta/backend/mailbox";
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

/** Read, unread, archive or delete for the ticked conversations of All inboxes, or one row's own button ("one"). */
export async function actOnConversations(form: FormData) {
  const { workspace } = await requireUser();
  const one = form.get("one");
  const [action, keys] = typeof one === "string" && one.includes("|") ? [one.split("|")[0], [one.split("|")[1]]] : [form.get("action"), form.getAll("key")];
  const result: inbox.Result = await mailbox.conversationAction(workspace.id, keys, action).catch((e) => { logFailure("Inbox action", e); return { error: "Something went wrong on our side. Please try again." }; });
  revalidatePath("/inbox");
  const target = new URL(back(form), "http://x");
  // From an open conversation, archive, delete and mark as unread go back to the list, as in Gmail: the
  // conversation is gone, or opening it again would mark it read.
  if (form.get("list") && (action === "archive" || action === "trash" || action === "unread") && !result.error) target.searchParams.delete("c");
  target.searchParams.delete("done");
  target.searchParams.set("done", result.error ?? result.done ?? "");
  redirect(target.pathname + target.search);
}

export type ForwardState = inbox.Result & { values?: Record<string, string> };

/** Forwards one email of a conversation. */
export async function forward(_: ForwardState, form: FormData): Promise<ForwardState> {
  const { workspace } = await requireUser();
  const values = { to: String(form.get("to") ?? ""), body: String(form.get("body") ?? "") };
  try {
    const result = await mailbox.forwardStored(workspace.id, form.get("key"), form.get("id"), { ...values, files: filesOf(form) });
    revalidatePath("/inbox");
    return result.done ? result : { ...result, values };
  } catch (e) {
    unstable_rethrow(e);
    logFailure("Forward", e);
    return { error: "Something went wrong on our side. Please try again.", values };
  }
}
