"use client";
import { useActionState } from "react";
import { sendContact, type ContactState } from "@/lib/site/actions";

const TOPICS = { general: "General question", sales: "Plans and pricing", setup: "Help setting up", support: "Support for my account", partnership: "Partnership or agency" };

export function ContactForm() {
  const [state, action, pending] = useActionState<ContactState, FormData>(sendContact, {});
  if (state.done) return <div className="contact-done" role="status"><h2>Message sent</h2><p>{state.done}</p></div>;
  const v = state.values ?? {};
  const err = (k: string) => state.fields?.[k] && <small className="error">{state.fields[k]}</small>;
  return (
    <form className="form contact-form" action={action}>
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      <div className="pair">
        <label>Your name<input name="name" required maxLength={80} autoComplete="name" defaultValue={v.name} />{err("name")}</label>
        <label>Work email<input name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={v.email} />{err("email")}</label>
      </div>
      <div className="pair">
        <label>Company <small>(optional)</small><input name="company" maxLength={120} autoComplete="organization" defaultValue={v.company} /></label>
        <label>Phone <small>(optional)</small><input name="phone" type="tel" maxLength={30} autoComplete="tel" defaultValue={v.phone} />{err("phone")}</label>
      </div>
      <label>What is it about?<select name="topic" defaultValue={v.topic ?? "general"}>{Object.entries(TOPICS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>Message<textarea name="message" rows={6} required maxLength={5000} defaultValue={v.message} />{err("message")}</label>
      {/* Left empty by people; bots fill it. */}
      <label className="hp" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Sending…" : "Send message"}</button></div>
    </form>
  );
}
