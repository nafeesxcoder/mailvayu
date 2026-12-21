"use client";
import { useActionState } from "react";
import { saveSettings } from "@/lib/campaigns/actions";

export function SettingsForm({ settings, canEdit }: { settings: { name: string; postalAddress: string }; canEdit: boolean }) {
  const [state, action, pending] = useActionState(saveSettings, {});
  const v = state.values ?? settings;
  const problem = (k: string) => state.fields?.[k] && <small className="error" id={`${k}-error`}>{state.fields[k]}</small>;
  return (
    <form className="panel form" action={action}>
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      {state.done && <p className="notice ok" role="status">{state.done}</p>}
      <label>Workspace name<input name="name" required maxLength={80} defaultValue={v.name} disabled={!canEdit} aria-invalid={state.fields?.name ? true : undefined} />{problem("name")}<small>Shown to people who unsubscribe, so use your company name</small></label>
      <label>Postal address
        <textarea name="postalAddress" rows={3} maxLength={300} required defaultValue={v.postalAddress} disabled={!canEdit} placeholder="Acme Pvt Ltd, 12 MG Road, Bengaluru 560001, India" aria-invalid={state.fields?.postalAddress ? true : undefined} />
        {problem("postalAddress")}
        <small>Printed at the bottom of every campaign email. US law (CAN-SPAM) requires a real postal address in marketing email.</small>
      </label>
      {canEdit ? <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button></div> : <p className="fine">Only the workspace owner or an admin can change these.</p>}
    </form>
  );
}
