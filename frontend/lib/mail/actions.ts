"use server";
import * as mailbox from "@mailvanta/backend/mailbox";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export type MailReplyState = mailbox.Result & { body?: string };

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
  const list = `/mail/${encodeURIComponent(account)}${view && view !== "inbox" ? `?v=${encodeURIComponent(view)}` : ""}`;
  let result: mailbox.Result & { moved?: boolean };
  try {
    result = await mailbox.mailAction(workspace.id, account, view, uids, action);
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
    const result = await mailbox.replyMail(workspace.id, form.get("account"), form.get("v"), form.get("uid"), { body, all: form.get("all") });
    return result.done ? result : { ...result, body };
  } catch (e) {
    unstable_rethrow(e);
    logFailure("Mail reply", e);
    return { error: "Something went wrong on our side. Please try again.", body };
  }
}
