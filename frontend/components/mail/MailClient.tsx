"use client";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { mailReply, type MailReplyState } from "@/lib/mail/actions";

/** Jumps to another email ID's mailbox. */
export function MailSwitch({ accounts, current }: { accounts: { id: string; email: string }[]; current: string }) {
  const router = useRouter();
  return (
    <label className="mail-switch">
      <span className="sr">Mailbox</span>
      <select value={current} onChange={(e) => router.push(`/mail/${e.target.value}`)}>
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
      </select>
    </label>
  );
}

/** Ticks or clears every message on the page. */
export function SelectAll() {
  return (
    <input type="checkbox" className="mail-check" aria-label="Select all emails on this page"
      onChange={(e) => e.currentTarget.form?.querySelectorAll<HTMLInputElement>('input[name="uid"]').forEach((box) => { box.checked = e.currentTarget.checked; })} />
  );
}

export function MailReplyForm({ account, view, uid, to, from, others }: { account: string; view: string; uid: number; to: string; from: string; others: number }) {
  const [state, action, pending] = useActionState<MailReplyState, FormData>(mailReply, {});
  return (
    <form className="reply form mail-reply" action={action} key={state.done ? Date.now() : "reply"}>
      <input type="hidden" name="account" value={account} />
      <input type="hidden" name="v" value={view} />
      <input type="hidden" name="uid" value={uid} />
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      {state.done && <p className="notice ok" role="status">{state.done}</p>}
      <label>Reply to {to}
        <textarea name="body" rows={6} required maxLength={20000} defaultValue={state.body} aria-invalid={state.fields?.body ? true : undefined} />
        {state.fields?.body && <small className="error">{state.fields.body}</small>}
        <small>Sent from {from}, in the same email thread, with the original email quoted below.</small>
      </label>
      <div className="row">
        <button className="btn" name="all" value="0" disabled={pending}>{pending ? "Sending…" : "Send reply"}</button>
        {others > 0 && <button className="btn outline" name="all" value="1" disabled={pending}>Reply to all ({others + 1})</button>}
      </div>
    </form>
  );
}
