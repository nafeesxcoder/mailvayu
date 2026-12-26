"use client";
import { useActionState, useState } from "react";
import { openSupport, replySupport, type SupportState } from "@/lib/support/actions";

/** A new request. Choosing "Cancel my plan" explains the refund rule first. */
export function NewRequestForm({ topics, defaultTopic, refundHours }: { topics: [string, string][]; defaultTopic?: string; refundHours: number }) {
  const [state, action, pending] = useActionState<SupportState, FormData>(openSupport, {});
  const first = topics.some(([t]) => t === defaultTopic) ? defaultTopic! : topics[0][0];
  const [topic, setTopic] = useState(state.values?.topic ?? first);
  const cancel = topic === "cancel";
  return (
    <form className="form support-form" action={action}>
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      <label>What do you need help with?
        <select name="topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
          {topics.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {cancel && <p className="notice">Ask within {refundHours} hours of a payment and we refund that payment in full. It goes back to your card or UPI account within 5 to 7 working days. After that, your plan works until the end of the time you paid for, then stops, and nothing more is charged.</p>}
      <label>{cancel ? "Why are you cancelling? (optional)" : "Your message"}
        <textarea name="message" rows={6} maxLength={5000} required={!cancel} defaultValue={state.values?.message} />
      </label>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Sending…" : cancel ? "Ask to cancel" : "Send"}</button></div>
    </form>
  );
}

export function ReplyForm({ id, closed }: { id: string; closed: boolean }) {
  const [state, action, pending] = useActionState<SupportState, FormData>(replySupport, {});
  return (
    <form className="form support-form" action={action}>
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      <input type="hidden" name="id" value={id} />
      <label>{closed ? "Need more help? Reply and we’ll look again" : "Reply"}
        <textarea name="message" rows={4} maxLength={5000} required defaultValue={state.values?.message} />
      </label>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Sending…" : "Send reply"}</button></div>
    </form>
  );
}
