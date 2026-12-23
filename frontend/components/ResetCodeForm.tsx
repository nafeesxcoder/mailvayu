"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Icon } from "./Icon";
import { resendResetCode, resetPassword } from "@/lib/auth/actions";

/** Step two of a password reset: the 6-digit code from the email and the new password, plus a way to get a new code. */
export function ResetCodeForm({ email }: { email: string }) {
  const [state, submit, pending] = useActionState(resetPassword, {});
  const [resent, resend, resending] = useActionState(resendResetCode, {});
  const [shown, setShown] = useState(false);
  const codeProblem = state.fields?.code ?? state.fields?.email;
  const passwordProblem = state.fields?.password;

  return (
    <div className="form">
      <header>
        <h1>Choose a new password</h1>
        <p>If <strong>{email}</strong> has a MailVayu account, we sent it a 6-digit code. Enter it with your new password.</p>
      </header>
      {resent.notice && !state.error && <p className="notice ok" role="status">{resent.notice}</p>}
      {(state.error || resent.error) && <p className="notice bad" role="alert">{state.error ?? resent.error}</p>}
      <form action={submit} style={{ display: "grid", gap: 20 }}>
        <input type="hidden" name="email" value={email} />
        <label>Reset code
          <input
            name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{6}\s*" maxLength={8} placeholder="123456"
            style={{ letterSpacing: "0.4em", fontSize: 22, textAlign: "center" }}
            aria-invalid={codeProblem ? true : undefined} aria-describedby={codeProblem ? "code-error" : undefined}
          />
          {codeProblem ? <small className="error" id="code-error">{codeProblem}</small> : <small>The code expires in 15 minutes.</small>}
        </label>
        <div className="field">
          <label htmlFor="password">New password</label>
          <div className="password">
            <input
              name="password" id="password" required minLength={8} maxLength={128} type={shown ? "text" : "password"} autoComplete="new-password" placeholder="Create a password"
              aria-invalid={passwordProblem ? true : undefined} aria-describedby={passwordProblem ? "password-error" : undefined}
            />
            <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}><Icon name={shown ? "eyeOff" : "eye"} /></button>
          </div>
          {passwordProblem ? <small className="error" id="password-error">{passwordProblem}</small> : <small>At least 8 characters</small>}
        </div>
        <button className="btn" disabled={pending}>{pending ? "Saving…" : "Save password"}{!pending && <Icon name="arrow" size={18} />}</button>
      </form>
      <form action={resend} className="alt">
        <input type="hidden" name="email" value={email} />
        Didn’t get it? Check spam, or <button className="link" disabled={resending} style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer" }}>{resending ? "sending…" : "Send a new code"}</button>
      </form>
      <p className="alt">Wrong address? <Link href="/forgot-password">Start again</Link> · <Link href="/login">Back to login</Link></p>
    </div>
  );
}
