"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { recheckAccount, saveAccount, sendTestEmail, type ActionState } from "@/lib/accounts/actions";

type Provider = "gmail" | "outlook" | "yahoo" | "google_workspace" | "microsoft" | "zoho" | "custom";
type Preset = { label: string; daily: number; maxDaily: number; help: string };
type Account = {
  id: string; fromName: string; email: string; provider: Provider; username: string;
  smtpHost: string; smtpPort: number; smtpSecurity: string; imapHost: string | null; imapPort: number | null; imapSecurity: string | null; dailyLimit: number; warmupStartedAt?: Date | string | null;
  authType?: "password" | "oauth";
};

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

export function AccountForm({ presets, account, dailyCap }: { presets: Record<Provider, Preset>; account?: Account; dailyCap: number | null }) {
  const [state, action, pending] = useActionState(saveAccount, {});
  const v = (k: string) => state.values?.[k];
  const [provider, setProvider] = useState<Provider>((v("provider") as Provider) ?? account?.provider ?? "gmail");
  const [shown, setShown] = useState(false);
  const preset = presets[provider];
  const max = Math.min(preset.maxDaily, dailyCap ?? Infinity);
  const custom = provider === "custom";

  return (
    <form className="panel form" action={action}>
      <Status state={state} />
      {pending && <p className="notice" role="status">Checking the login with the mail server. This can take up to 20 seconds…</p>}
      {account && <input type="hidden" name="id" value={account.id} />}
      <label>Where is this email hosted?
        <select name="provider" value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
          {(Object.keys(presets) as Provider[]).map((p) => <option key={p} value={p}>{presets[p].label}</option>)}
        </select>
      </label>
      <p className="notice">{preset.help}</p>
      <div className="pair">
        <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="off" defaultValue={v("email") ?? account?.email} {...invalid(state, "email")} /><Problem state={state} name="email" /></label>
        <label>Sender name<input name="fromName" required maxLength={80} placeholder="Rahul from Acme" defaultValue={v("fromName") ?? account?.fromName} {...invalid(state, "fromName")} /><Problem state={state} name="fromName" /><small>What people see in their inbox</small></label>
      </div>
      {account?.authType === "oauth" ? <p className="notice">Connected by signing in with {account.provider === "microsoft" ? "Microsoft" : "Google"}. <a className="link" href={`/api/oauth/${account.provider === "microsoft" ? "microsoft" : "google"}/start?hint=${encodeURIComponent(account.email)}`}>Sign in again</a> if it stops working.</p> : <div className="field">
        <label htmlFor="password">{provider === "gmail" || provider === "google_workspace" || provider === "yahoo" ? "App Password" : "Password or App Password"}</label>
        <div className="password">
          <input id="password" name="password" type={shown ? "text" : "password"} maxLength={500} autoComplete="new-password" required={!account} placeholder={account ? "Leave empty to keep the saved password" : undefined} {...invalid(state, "password")} />
          <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</button>
        </div>
        <Problem state={state} name="password" />
        <small>Stored encrypted. MailVayu never shows it again.</small>
      </div>}
      <label>Daily sending limit
        <input name="dailyLimit" type="number" min={1} max={max} required defaultValue={v("dailyLimit") ?? account?.dailyLimit ?? Math.min(preset.daily, max)} key={provider} {...invalid(state, "dailyLimit")} />
        <Problem state={state} name="dailyLimit" />
        <small>Up to {max.toLocaleString("en-US")} a day for {preset.label}. This keeps the ID out of spam.</small>
      </label>

      <fieldset className="checks">
        <legend>Is this email ID already in regular use?</legend>
        <label><input type="radio" name="inUse" value="yes" required defaultChecked={(v("inUse") ?? (account ? (account.warmupStartedAt ? "no" : "yes") : undefined)) === "yes"} />
          Yes, it has been in use for a month or more. Start at the full daily limit.</label>
        <label><input type="radio" name="inUse" value="no" defaultChecked={(v("inUse") ?? (account ? (account.warmupStartedAt ? "no" : "yes") : undefined)) === "no"} />
          No, it’s new. Warm it up safely: 40% of the limit in week one, 70% in week two, then all of it.</label>
        <Problem state={state} name="inUse" />
        <small>New email IDs that send their full limit from day one often get blocked by Gmail, Outlook and Yahoo.</small>
      </fieldset>

      <details className="advanced" open={custom || undefined}>
        <summary>{custom ? "Server settings" : "Advanced settings"}</summary>
        <div className="form">
          <label>Username<input name="username" maxLength={254} autoComplete="off" placeholder="Same as the email address" defaultValue={v("username") ?? (account && account.username !== account.email ? account.username : "")} /><small>Only if your host gives you a different login name</small></label>
          {custom && <>
            <div className="trio">
              <label>SMTP server<input name="smtpHost" maxLength={253} placeholder="smtp.example.com" defaultValue={v("smtpHost") ?? account?.smtpHost} {...invalid(state, "smtpHost")} /><Problem state={state} name="smtpHost" /></label>
              <label>Port<input name="smtpPort" inputMode="numeric" maxLength={5} placeholder="587" defaultValue={v("smtpPort") ?? account?.smtpPort} {...invalid(state, "smtpPort")} /><Problem state={state} name="smtpPort" /></label>
              <label>Security<select name="smtpSecurity" defaultValue={v("smtpSecurity") ?? account?.smtpSecurity ?? "starttls"}><option value="ssl">SSL</option><option value="starttls">STARTTLS</option><option value="none">None</option></select></label>
            </div>
            <div className="trio">
              <label>IMAP server<input name="imapHost" maxLength={253} placeholder="imap.example.com" defaultValue={v("imapHost") ?? account?.imapHost ?? ""} {...invalid(state, "imapHost")} /><Problem state={state} name="imapHost" /></label>
              <label>Port<input name="imapPort" inputMode="numeric" maxLength={5} placeholder="993" defaultValue={v("imapPort") ?? account?.imapPort ?? ""} {...invalid(state, "imapPort")} /><Problem state={state} name="imapPort" /></label>
              <label>Security<select name="imapSecurity" defaultValue={v("imapSecurity") ?? account?.imapSecurity ?? "ssl"}><option value="ssl">SSL</option><option value="starttls">STARTTLS</option><option value="none">None</option></select></label>
            </div>
            <small className="fine">IMAP lets MailVayu show replies in your inbox. Leave it empty to only send.</small>
          </>}
        </div>
      </details>

      <div className="row"><button className="btn" disabled={pending}>{pending ? "Checking…" : account ? "Save and check" : "Connect email ID"}</button><Link className="btn outline" href="/accounts">Cancel</Link></div>
    </form>
  );
}

export function RecheckButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(recheckAccount, {});
  return (
    <form action={action} className="stack">
      <input type="hidden" name="id" value={id} />
      <button className="btn outline" disabled={pending}>{pending ? "Checking…" : "Check connection"}</button>
      <Status state={state} />
    </form>
  );
}

export function TestEmailForm({ id, defaultTo }: { id: string; defaultTo: string }) {
  const [state, action, pending] = useActionState(sendTestEmail, {});
  return (
    <form className="inline-form" action={action}>
      <input type="hidden" name="id" value={id} />
      <label>Send a test email to<input name="to" type="email" required maxLength={254} defaultValue={state.values?.to ?? defaultTo} {...invalid(state, "to")} /></label>
      <button className="btn outline" disabled={pending}>{pending ? "Sending…" : "Send test email"}</button>
      <Problem state={state} name="to" /><Status state={state} />
    </form>
  );
}
