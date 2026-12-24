"use client";
import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { Icon } from "@/components/Icon";
import { sendContact, type ContactState } from "@/lib/site/actions";

const TOPICS = { general: "General question", sales: "Plans and pricing", setup: "Help setting up", support: "Support for my account", partnership: "Partnership or agency" };

export function ContactForm() {
  const [state, action, pending] = useActionState<ContactState, FormData>(sendContact, {});
  const form = useRef<HTMLFormElement>(null);
  const confirmation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const feedback = confirmation.current ?? form.current?.querySelector<HTMLElement>('[role="alert"], [aria-invalid="true"]');
    feedback?.focus();
  }, [state]);

  if (state.done) return (
    <div className="contact-done" ref={confirmation} role="status" tabIndex={-1}>
      <Icon name="check" size={32} />
      <h2>Message sent</h2>
      <p>{state.done}</p>
      <Link className="btn outline" href="/">Back to home</Link>
    </div>
  );

  function field(name: string, fallback?: string) {
    const invalid = !!state.fields?.[name];
    return {
      name,
      defaultValue: state.values?.[name] ?? fallback,
      "aria-invalid": invalid || undefined,
      "aria-describedby": invalid ? `contact-${name}-error` : undefined,
    };
  }
  const error = (name: string) => state.fields?.[name] && (
    <small className="error" id={`contact-${name}-error`}>{state.fields[name]}</small>
  );

  return (
    <form ref={form} className="form contact-form" action={action} aria-labelledby="contact-form-title" aria-busy={pending}>
      <header className="contact-form-head">
        <h2 id="contact-form-title">Send us a message</h2>
        <p><Icon name="clock" size={16} /> We reply within one working day.</p>
      </header>
      {state.error && <p className="notice bad" role="alert" tabIndex={-1}>{state.error}</p>}
      <div className="pair">
        <label>
          Your name
          <input {...field("name")} required maxLength={80} autoComplete="name" placeholder="Full name" />
          {error("name")}
        </label>
        <label>
          Work email
          <input {...field("email")} type="email" required maxLength={254} autoComplete="email" placeholder="you@company.com" />
          {error("email")}
        </label>
      </div>
      <div className="pair">
        <label>
          <span>Company <small>(optional)</small></span>
          <input {...field("company")} maxLength={120} autoComplete="organization" placeholder="Company name" />
          {error("company")}
        </label>
        <label>
          <span>Phone <small>(optional)</small></span>
          <input {...field("phone")} type="tel" maxLength={30} autoComplete="tel" placeholder="Phone number" />
          {error("phone")}
        </label>
      </div>
      <label>
        What can we help with?
        {/* Reapply the submitted option when React resets the form after a validation error. */}
        <select key={state.values?.topic} {...field("topic", "general")}>
          {Object.entries(TOPICS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        {error("topic")}
      </label>
      <label>
        Message
        <textarea {...field("message")} rows={4} required minLength={10} maxLength={5000} placeholder="Tell us a little more…" />
        {error("message")}
      </label>
      {/* Left empty by people; bots fill it. */}
      <label className="hp" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      <button type="submit" className="btn contact-send" disabled={pending}>
        {pending ? "Sending…" : <>Send message <Icon name="sent" size={18} /></>}
      </button>
    </form>
  );
}
