"use client";
import { useActionState } from "react";
import { AttachFiles } from "@/components/mail/AttachFiles";
import { forward, type ForwardState } from "@/lib/inbox/actions";

/** Forward one email of a conversation, like Gmail: to whom, an optional note, and more files. */
export function ForwardForm({ conversation, id, subject, from }: { conversation: string; id: string; subject: string; from: string }) {
  const [state, action, pending] = useActionState<ForwardState, FormData>(forward, {});
  const v = state.values ?? {};
  return (
    <div className="mail-forward">
      <form className="form" action={action} key={state.done ? Date.now() : "forward"}>
        <input type="hidden" name="key" value={conversation} />
        <input type="hidden" name="id" value={id} />
        {state.error && <p className="notice bad" role="alert">{state.error}</p>}
        <p className="fine">Forwarding “{subject || "(no subject)"}”</p>
        <label>Forward to
          <input name="to" required maxLength={2000} placeholder="name@company.com, another@company.com" defaultValue={v.to} aria-invalid={state.fields?.to ? true : undefined} />
          {state.fields?.to && <small className="error">{state.fields.to}</small>}
        </label>
        <label>Add a note <span className="fine">(optional)</span><textarea name="body" rows={4} maxLength={20000} defaultValue={v.body} /></label>
        <small className="fine">Sent from {from}, with this email’s attachments.</small>
        <div className="row compose-foot">
          <button className="btn" disabled={pending}>{pending ? "Forwarding…" : "Forward"}</button>
          <AttachFiles />
        </div>
      </form>
      {state.done && <p className="notice ok" role="status">{state.done}</p>}
    </div>
  );
}
