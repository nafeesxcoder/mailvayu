"use client";
import { useActionState } from "react";
import { compose, type ReplyState } from "@/lib/inbox/actions";

export function ComposeForm({ accounts, to, from }: { accounts: { id: string; email: string }[]; to?: string; from?: string }) {
  const [state, action, pending] = useActionState<ReplyState & { values?: Record<string, string> }, FormData>(compose, {});
  const v = state.values ?? {};
  const err = (k: string) => state.fields?.[k] && <small className="error">{state.fields[k]}</small>;
  return (
    <form className="form" action={action}>
      <h2>New email</h2>
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      <label>From<select name="accountId" defaultValue={v.accountId ?? (accounts.some((a) => a.id === from) ? from : accounts[0]?.id)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}</select>{err("accountId")}</label>
      <label>To<input name="to" type="email" required maxLength={254} defaultValue={v.to ?? to} aria-invalid={state.fields?.to ? true : undefined} />{err("to")}</label>
      <label>Subject<input name="subject" required maxLength={200} defaultValue={v.subject} />{err("subject")}</label>
      <label>Message<textarea name="body" rows={9} required maxLength={20000} defaultValue={v.body} />{err("body")}</label>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Sending…" : "Send email"}</button></div>
    </form>
  );
}
