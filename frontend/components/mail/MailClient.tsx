"use client";
import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { mailForward, mailReply, type ComposeState, type MailReplyState } from "@/lib/mail/actions";
import { AttachFiles } from "./AttachFiles";
import { startNavigating } from "./NavProgress";

export function FolderPicker({ current, children }: { current: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <select className="mail-folder-picker" aria-label="Open folder" value={current}
      onChange={(event) => { startNavigating(); router.push(event.currentTarget.value); }}>
      {children}
    </select>
  );
}

/** Shown while the mail server works on what was clicked, so nobody clicks twice. */
export function MailWorking() {
  const { pending } = useFormStatus();
  return pending ? <span className="mail-working" role="status"><span className="mail-spinner" aria-hidden="true" />Working…</span> : null;
}

/** Empty Trash or Spam, after asking: it can't be undone. */
export function EmptyFolder({ label, question }: { label: string; question: string }) {
  return <button className="inline-link" name="action" value="empty" onClick={(e) => { if (!confirm(question)) e.preventDefault(); }}>{label}</button>;
}

/** "Move to" for the ticked emails: picking a folder or label moves them right away. */
export function MoveTo({ targets }: { targets: { id: string; label: string }[] }) {
  if (!targets.length) return null;
  return (
    <label className="mail-move mail-act">
      <span className="sr">Move to</span>
      <select name="target" defaultValue="" title="Move to"
        onChange={(e) => { const form = e.currentTarget.form; const go = form?.querySelector<HTMLButtonElement>('button[value="move"]'); if (e.currentTarget.value && form && go) form.requestSubmit(go); }}>
        <option value="" disabled>Move to…</option>
        {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      <button className="sr" name="action" value="move" tabIndex={-1}>Move</button>
    </label>
  );
}

/** Forward, like Gmail: to whom, an optional note, and more files. The email's own attachments go along. */
export function MailForwardForm({ account, view, uid, from }: { account: string; view: string; uid: number; from: string }) {
  const [state, action, pending] = useActionState<ComposeState, FormData>(mailForward, {});
  const v = state.values ?? {};
  return (
    <details className="mail-forward" open={Boolean(state.error || state.fields) || undefined}>
      <summary className="btn outline">Forward</summary>
      <form className="form" action={action} key={state.done ? Date.now() : "forward"}>
        <input type="hidden" name="account" value={account} />
        <input type="hidden" name="v" value={view} />
        <input type="hidden" name="uid" value={uid} />
        {state.error && <p className="notice bad" role="alert">{state.error}</p>}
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
    </details>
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
      <div className="row compose-foot">
        <button className="btn" name="all" value="0" disabled={pending}>{pending ? "Sending…" : "Send reply"}</button>
        {others > 0 && <button className="btn outline" name="all" value="1" disabled={pending}>Reply to all ({others + 1})</button>}
        <AttachFiles />
      </div>
    </form>
  );
}
