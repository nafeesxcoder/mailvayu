"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { knownProvider, senderName } from "@mailvanta/backend/address";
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

const APP_PASSWORD: Partial<Record<Provider, { text: string; link: string; label: string }>> = {
  gmail: { text: "Gmail needs an App Password, not your normal password.", link: "https://myaccount.google.com/apppasswords", label: "Create a Gmail App Password" },
  google_workspace: { text: "Google Workspace needs an App Password, not your normal password.", link: "https://myaccount.google.com/apppasswords", label: "Create a Google App Password" },
  yahoo: { text: "Yahoo needs an App Password, not your normal password: Account security → Generate app password. Paste it here.", link: "https://login.yahoo.com/account/security", label: "Open Yahoo account security" },
  outlook: { text: "Outlook and Hotmail may need an App Password: Security → Advanced security options → App passwords.", link: "https://account.live.com/proofs/AppPassword", label: "Create a Microsoft App Password" },
};

/**
 * A Google page for the email ID being connected, not whichever Google account this computer is signed in to: Google
 * fills in the address and asks for its password if needed.
 */
const googleFor = (email: string, page: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ? `https://accounts.google.com/AccountChooser?Email=${encodeURIComponent(email)}&continue=${encodeURIComponent(page)}`
  : page);

function GoogleHelp({ text, email }: { text: string; email: string }) {
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const open = { className: "link", target: "_blank", rel: "noopener noreferrer" } as const;
  return (
    <p className="notice">
      {text} <a {...open} href={googleFor(email, "https://myaccount.google.com/apppasswords")}>{valid ? `Create an App Password for ${email}` : "Create an App Password"}</a>, name it MailVayu, and paste the 16 letters here.
      {" "}Google opens for this email ID, and asks for its password if this computer isn’t signed in to it.
      {" "}If Google says the setting isn’t available, <a {...open} href={googleFor(email, "https://myaccount.google.com/signinoptions/two-step-verification")}>turn on 2-Step Verification</a> first.
    </p>
  );
}

/** Connecting needs only the address and password. Everything else is worked out, and can be changed under Advanced. */
export function AccountForm({ presets, account, dailyCap, defaultName }: { presets: Record<Provider, Preset>; account?: Account; dailyCap: number | null; defaultName?: string }) {
  const [state, action, pending] = useActionState(saveAccount, {});
  const v = (k: string) => state.values?.[k];
  const [provider, setProvider] = useState<Provider | "auto">((v("provider") as Provider | "auto" | undefined) ?? account?.provider ?? "auto");
  const [email, setEmail] = useState(v("email") ?? account?.email ?? "");
  const [shown, setShown] = useState(false);
  // Known from the address while typing, so the right password help shows. The server checks again, and looks up company domains.
  const guess = provider === "auto" ? knownProvider(email) : provider;
  const preset = guess ? presets[guess] : null;
  const max = preset ? Math.min(preset.maxDaily, dailyCap ?? Infinity) : dailyCap ?? undefined;
  const custom = provider === "custom";
  const help = guess ? APP_PASSWORD[guess] : undefined;
  const advancedProblem = ["provider", "fromName", "dailyLimit", "smtpHost", "smtpPort", "imapHost", "imapPort", "username"].some((k) => state.fields?.[k]);
  const inUse = v("inUse") ?? (account?.warmupStartedAt ? "no" : "yes");

  return (
    <form className="panel form" action={action}>
      <Status state={state} />
      {pending && <p className="notice" role="status">Checking the login with the mail server. This can take up to 20 seconds…</p>}
      {account && <input type="hidden" name="id" value={account.id} />}
      <label>Email address
        <input name="email" type="email" required maxLength={254} autoComplete="off" placeholder="you@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} {...invalid(state, "email")} />
        <Problem state={state} name="email" />
      </label>
      {account?.authType === "oauth" ? <p className="notice">Connected by signing in with {account.provider === "microsoft" ? "Microsoft" : "Google"}. <a className="link" href={`/api/oauth/${account.provider === "microsoft" ? "microsoft" : "google"}/start?hint=${encodeURIComponent(account.email)}`}>Sign in again</a> if it stops working.</p> : <div className="field">
        <label htmlFor="password">{help ? "App Password" : "Password"}</label>
        <div className="password">
          <input id="password" name="password" type={shown ? "text" : "password"} maxLength={500} autoComplete="new-password" required={!account} placeholder={account ? "Keep current password" : help ? "e.g. abcd efgh ijkl mnop" : undefined} {...invalid(state, "password")} />
          <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</button>
        </div>
        <Problem state={state} name="password" />
        <small>Stored encrypted. MailVayu never shows it again.</small>
      </div>}
      {help && !account && (guess === "gmail" || guess === "google_workspace"
        ? <GoogleHelp text={help.text} email={email.trim()} />
        : <p className="notice">{help.text} <a className="link" href={help.link} target="_blank" rel="noopener noreferrer">{help.label}</a></p>)}

      <details className="advanced" open={custom || advancedProblem || undefined}>
        <summary>Advanced settings</summary>
        <div className="form">
          <label>Sender name<input name="fromName" maxLength={80} placeholder={email.includes("@") ? `Automatic: ${senderName(email, defaultName)}` : "Automatic: from the address or your name"} defaultValue={v("fromName") ?? account?.fromName} {...invalid(state, "fromName")} /><Problem state={state} name="fromName" /><small>What people see in their inbox. Leave empty to use the name shown.</small></label>
          <label>Where is this email hosted?
            <select name="provider" value={provider} onChange={(e) => setProvider(e.target.value as Provider | "auto")} {...invalid(state, "provider")}>
              {!account && <option value="auto">Find it automatically (recommended)</option>}
              {(Object.keys(presets) as Provider[]).map((p) => <option key={p} value={p}>{presets[p].label}</option>)}
            </select>
            <Problem state={state} name="provider" />
          </label>
          {provider !== "auto" && <p className="notice">{presets[provider].help}</p>}
          <label>Daily sending limit
            <input name="dailyLimit" type="number" min={1} max={max} key={provider} defaultValue={v("dailyLimit") ?? account?.dailyLimit ?? ""} placeholder={max ? `Automatic: ${max.toLocaleString("en-US")} a day` : "Automatic: the safe limit"} {...invalid(state, "dailyLimit")} />
            <Problem state={state} name="dailyLimit" />
            <small>Leave empty for the safe limit{preset ? ` of ${preset.label} (${Math.min(preset.maxDaily, dailyCap ?? Infinity).toLocaleString("en-US")} a day)` : ""}. This keeps the ID out of spam.</small>
          </label>
          <fieldset className="checks">
            <legend>Is this email ID already in regular use?</legend>
            <label><input type="radio" name="inUse" value="yes" defaultChecked={inUse === "yes"} /> Yes, for a month or more. Start at the full daily limit.</label>
            <label><input type="radio" name="inUse" value="no" defaultChecked={inUse === "no"} /> No, it’s new. Warm it up safely: 40% of the limit in week one, 70% in week two, then all of it.</label>
            <small>New email IDs that send their full limit from day one often get blocked by Gmail, Outlook and Yahoo.</small>
          </fieldset>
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
            <small className="fine">IMAP lets MailVayu show replies and the whole mailbox. Leave it empty to only send.</small>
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
