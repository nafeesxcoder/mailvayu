"use client";
import { useActionState, type ReactNode } from "react";
import { blockEmail, type ActionState } from "@/lib/contacts/actions";

function Problem({ state, name }: { state: ActionState; name: string }) {
  const text = state.fields?.[name];
  return text ? <small className="error" id={`${name}-error`}>{text}</small> : null;
}
const invalid = (state: ActionState, name: string) => (state.fields?.[name] ? ({ "aria-invalid": true, "aria-describedby": `${name}-error` } as const) : {});
function Status({ state }: { state: ActionState }) {
  if (state.error) return <p className="notice bad" role="alert">{state.error}</p>;
  if (state.done) return <p className="notice ok" role="status">{state.done}</p>;
  return null;
}

export function BlockForm() {
  const [state, action, pending] = useActionState(blockEmail, {});
  return (
    <form className="inline-form" action={action} key={state.done}>
      <label>Email address to block<input name="email" type="email" required maxLength={254} placeholder="name@example.com" defaultValue={state.done ? "" : state.values?.email} {...invalid(state, "email")} /></label>
      <button className="btn" disabled={pending}>{pending ? "Adding…" : "Add to list"}</button>
      <Problem state={state} name="email" /><Status state={state} />
    </form>
  );
}

/** A submit button that asks first. Without JavaScript it simply submits. */
export function ConfirmButton({ children, message, className = "btn outline danger" }: { children: ReactNode; message: string; className?: string }) {
  return <button className={className} onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>{children}</button>;
}
