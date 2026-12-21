"use client";
import { useActionState } from "react";
import { invite, type TeamState } from "@/lib/team/actions";

export function InviteForm({ canInviteAdmins }: { canInviteAdmins: boolean }) {
  const [state, action, pending] = useActionState<TeamState, FormData>(invite, {});
  return (
    <form className="inline-form" action={action} key={state.done ?? "invite"}>
      <label>Invite by email<input name="email" type="email" required maxLength={254} placeholder="colleague@company.com" defaultValue={state.values?.email} aria-invalid={state.fields?.email ? true : undefined} /></label>
      <label className="narrow-field">Role<select name="role" defaultValue={state.values?.role ?? "member"}><option value="member">Member</option>{canInviteAdmins && <option value="admin">Admin</option>}</select></label>
      <button className="btn" disabled={pending}>{pending ? "Sending…" : "Send invitation"}</button>
      {state.fields?.email && <small className="error">{state.fields.email}</small>}
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      {state.done && <p className="notice ok" role="status">{state.done}</p>}
    </form>
  );
}
