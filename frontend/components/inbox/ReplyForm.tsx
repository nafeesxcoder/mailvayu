"use client";
import { useActionState } from "react";
import { AttachFiles } from "@/components/mail/AttachFiles";
import { reply, type ReplyState } from "@/lib/inbox/actions";

export function ReplyForm({ conversation, to, from }: { conversation: string; to: string; from: string }) {
  const [state, action, pending] = useActionState<ReplyState, FormData>(reply, {});
  return (
    <form className="reply form" action={action} key={state.done ? Date.now() : "reply"}>
      <input type="hidden" name="key" value={conversation} />
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      {state.done && <p className="notice ok" role="status">{state.done}</p>}
      <label>Reply to {to}<textarea name="body" rows={5} required maxLength={20000} defaultValue={state.body} aria-invalid={state.fields?.body ? true : undefined} />
        {state.fields?.body && <small className="error">{state.fields.body}</small>}
        <small>Sent from {from}, in the same email thread.</small></label>
      <div className="row compose-foot"><button className="btn" disabled={pending}>{pending ? "Sending…" : "Send reply"}</button><AttachFiles /></div>
    </form>
  );
}
