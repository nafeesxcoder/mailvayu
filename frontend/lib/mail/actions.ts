"use server";
import * as inbox from "@mailvanta/backend/inbox";
import * as mailbox from "@mailvanta/backend/mailbox";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export type MailReplyState = mailbox.Result & { body?: string };
export type ComposeState = inbox.Result & { values?: Record<string, string> };

/** Files picked with the paperclip; empty file inputs send one empty entry, which is left out. */
const filesOf = (form: FormData) => form.getAll("files").filter((f) => f instanceof File && f.size > 0);

/** Only links back into the mailbox pages are followed. */
function inMail(value: FormDataEntryValue | null, fallback: string) {
  return typeof value === "string" && /^\/mail(\/|\?|$)/.test(value) && !value.startsWith("//") ? value : fallback;
}
function withNotice(url: string, key: "done" | "problem", text: string) {
  const u = new URL(url, "http://mailvayu.local");
  u.searchParams.delete("done");
  u.searchParams.delete("problem");
  if (text) u.searchParams.set(key, text);
  return u.pathname + u.search;
}
function logFailure(where: string, e: unknown) {
  const err = e as { code?: string; cause?: { code?: string }; name?: string };
  console.error(`${where} failed:`, err.cause?.code ?? err.code ?? err.name ?? "unknown");
}

/**
 * Archive, spam, delete, read, star… for the ticked messages, or for one message when a row's own button ("one")
 * was pressed. Goes back to the folder when messages left it, otherwise to the page it came from.
 */
export async function mailAct(form: FormData) {
  const { workspace } = await requireUser();
  const account = String(form.get("account") ?? "");
  const view = String(form.get("v") ?? "inbox");
  const one = form.get("one");
  const [action, uids] = typeof one === "string" && one.includes(":") ? [one.split(":")[0], [one.split(":")[1]]] : [form.get("action"), form.getAll("uid")];
  const list = `/mail/${encodeURIComponent(account)}${view ? `?v=${encodeURIComponent(view)}` : ""}`;
  let result: mailbox.Result & { moved?: boolean };
  try {
    result = await mailbox.mailAction(workspace.id, account, view, uids, action, form.get("target"));
  } catch (e) {
    unstable_rethrow(e);
    logFailure("Mail action", e);
    result = { error: "Something went wrong on our side. Please try again." };
  }
  const target = result.moved ? inMail(form.get("list"), inMail(form.get("back"), list)) : inMail(form.get("back"), list);
  redirect(withNotice(target, result.error ? "problem" : "done", result.error ?? result.done ?? ""));
}

export async function mailReply(_: MailReplyState, form: FormData): Promise<MailReplyState> {
  const { workspace } = await requireUser();
  const body = String(form.get("body") ?? "");
  try {
    const result = await mailbox.replyMail(workspace.id, form.get("account"), form.get("v"), form.get("uid"), { body, all: form.get("all"), files: filesOf(form) });
    return result.done ? result : { ...result, body };
  } catch (e) {
    unstable_rethrow(e);
    logFailure("Mail reply", e);
    return { error: "Something went wrong on our side. Please try again.", body };
  }
}

/** A new email from the mailbox's compose window. Goes back to the folder it was written over. */
export async function mailCompose(_: ComposeState, form: FormData): Promise<ComposeState> {
  const { workspace } = await requireUser();
  const values = Object.fromEntries(["accountId", "to", "cc", "bcc", "subject", "body"].map((k) => [k, String(form.get(k) ?? "")]));
  try {
    const result = await inbox.sendNew(workspace.id, values, filesOf(form));
    if (!result.done) return { ...result, values };
    // The email ID's Sent folder has a new email, so a kept copy of it is out of date.
    mailbox.forgetPages(values.accountId, ["sent"]);
  } catch (e) {
    unstable_rethrow(e);
    logFailure("Compose", e);
    return { error: "Something went wrong on our side. Please try again.", values };
  }
  revalidatePath("/sent");
  redirect(withNotice(inMail(form.get("back"), `/mail/${encodeURIComponent(values.accountId)}`), "done", "Email sent."));
}

/** Forwards the open email, with its attachments and any added, from the same email ID. */
export async function mailForward(_: ComposeState, form: FormData): Promise<ComposeState> {
  const { workspace } = await requireUser();
  const values = { to: String(form.get("to") ?? ""), body: String(form.get("body") ?? "") };
  try {
    const result = await mailbox.forwardMail(workspace.id, form.get("account"), form.get("v"), form.get("uid"), { ...values, files: filesOf(form) });
    revalidatePath("/sent");
    return result.done ? result : { ...result, values };
  } catch (e) {
    unstable_rethrow(e);
    logFailure("Forward", e);
    return { error: "Something went wrong on our side. Please try again.", values };
  }
}
