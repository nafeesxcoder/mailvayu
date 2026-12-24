"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Icon } from "@/components/Icon";
import { mailCompose, type ComposeState } from "@/lib/mail/actions";
import { AttachFiles } from "./AttachFiles";

/** Gmail's compose window: To, Subject, the message and attachments, sent from the open email ID. */
export function ComposeBox({ account, close }: { account: { id: string; email: string }; close: string }) {
  const [state, action, pending] = useActionState<ComposeState, FormData>(mailCompose, {});
  const v = state.values ?? {};
  const [copies, setCopies] = useState(Boolean(v.cc || v.bcc));
  const err = (k: string) => state.fields?.[k] && <small className="error" id={`compose-${k}-error`}>{state.fields[k]}</small>;
  return (
    <section className="compose-box" aria-label="New email">
      <header><b>New email</b><Link href={close} scroll={false} aria-label="Close" title="Close"><Icon name="close" size={18} /></Link></header>
      <form action={action}>
        <input type="hidden" name="accountId" value={account.id} />
        <input type="hidden" name="back" value={close} />
        {state.error && <p className="notice bad" role="alert">{state.error}</p>}
        <p className="compose-line"><span>From</span><b>{account.email}</b></p>
        <div className="compose-line">
          <label htmlFor="compose-to">To</label>
          <input id="compose-to" name="to" type="email" multiple required maxLength={2000} autoFocus defaultValue={v.to} aria-invalid={state.fields?.to ? true : undefined} aria-describedby={state.fields?.to ? "compose-to-error" : undefined} />
          {!copies && <button type="button" className="inline-link" onClick={() => setCopies(true)}>Cc Bcc</button>}
        </div>
        {err("to")}
        {copies && <>
          <label className="compose-line"><span>Cc</span><input name="cc" type="email" multiple maxLength={2000} defaultValue={v.cc} aria-invalid={state.fields?.cc ? true : undefined} /></label>
          {err("cc")}
          <label className="compose-line"><span>Bcc</span><input name="bcc" type="email" multiple maxLength={2000} defaultValue={v.bcc} aria-invalid={state.fields?.bcc ? true : undefined} /></label>
          {err("bcc")}
        </>}
        <label className="compose-line"><span className="sr">Subject</span><input name="subject" required maxLength={200} placeholder="Subject" defaultValue={v.subject} aria-invalid={state.fields?.subject ? true : undefined} /></label>
        {err("subject")}
        <textarea name="body" rows={11} required maxLength={20000} aria-label="Message" defaultValue={v.body} aria-invalid={state.fields?.body ? true : undefined} />
        {err("body")}
        <div className="compose-foot">
          <button className="btn" disabled={pending}>{pending ? "Sending…" : "Send"}</button>
          <AttachFiles />
        </div>
      </form>
    </section>
  );
}
