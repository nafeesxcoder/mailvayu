"use client";
import Link from "next/link";
import { Icon } from "./Icon";
import { useActionState, useState } from "react";
import { saveSettings } from "@/lib/campaigns/actions";

export function SettingsForm({ settings, canEdit, sender }: { sender?: string; settings: { name: string; postalAddress: string }; canEdit: boolean }) {
  const [state, action, pending] = useActionState(saveSettings, {});
  const [address, setAddress] = useState(settings.postalAddress);
  const problem = (k: string) => state.fields?.[k] && <small className="error" id={`${k}-error`}>{state.fields[k]}</small>;
  return (
    <div className="cols settings-layout">
      <form className="panel form" action={action}>
        {state.error && <p className="notice bad" role="alert">{state.error}</p>}
        {state.done && <p className="notice ok" role="status">{state.done}</p>}
        <label>Workspace name<input name="name" required maxLength={80} defaultValue={state.values?.name ?? settings.name} disabled={!canEdit} aria-invalid={state.fields?.name ? true : undefined} />{problem("name")}<small>People see this name on the unsubscribe page.</small></label>
        <label>Postal address (optional)
          <textarea name="postalAddress" rows={3} maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} disabled={!canEdit} placeholder="Acme Pvt Ltd, 12 MG Road, Bengaluru 560001, India" aria-invalid={state.fields?.postalAddress ? true : undefined} />
          {problem("postalAddress")}
          <small>If you add one, it appears at the bottom of every email.</small>
        </label>
        {canEdit ? <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button></div> : <p className="fine">Only the workspace owner or an admin can change these.</p>}
      </form>
      <aside className="panel footer-preview">
        <h2><Icon name="mailbox" size={18} />Email footer preview</h2>
        <p className="fine">Your sender name comes from the email account you choose.</p>
        <div>
          <p>{sender || "Sender name"}{address.trim() ? ` · ${address.trim().replace(/\n/g, ", ")}` : ""}</p>
          <p>If you’d rather not hear from me again, just reply “stop”.</p>
        </div>
        <Link className="link" href="/accounts">Manage sender names <Icon name="arrow" size={15} /></Link>
      </aside>
    </div>
  );
}
