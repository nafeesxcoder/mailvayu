"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Icon } from "./Icon";
import { resendCode, verifyEmail } from "@/lib/auth/actions";

/** Step two of sign-up: the 6-digit code from the email, plus a way to get a new one. */
export function VerifyCodeForm({ email, next }: { email: string; next?: string }) {
  const [state, submit, pending] = useActionState(verifyEmail, {});
  const [resent, resend, resending] = useActionState(resendCode, {});
  const problem = state.fields?.code ?? state.fields?.email;

  return (
    <div className="form">
      <header>
        <h1>Check your email</h1>
        <p>We sent a 6-digit code to <strong>{email}</strong>. Enter it below to finish creating your account.</p>
      </header>
      {resent.notice && !state.error && <p className="notice ok" role="status">{resent.notice}</p>}
      {(state.error || resent.error) && <p className="notice bad" role="alert">{state.error ?? resent.error}</p>}
      <form action={submit} style={{ display: "grid", gap: 20 }}>
        <input type="hidden" name="email" value={email} />
        {next && <input type="hidden" name="next" value={next} />}
        <label>Confirmation code
          <input
            name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{6}\s*" maxLength={8} placeholder="123456"
            style={{ letterSpacing: "0.4em", fontSize: 22, textAlign: "center" }}
            aria-invalid={problem ? true : undefined} aria-describedby={problem ? "code-error" : undefined}
          />
          {problem ? <small className="error" id="code-error">{problem}</small> : <small>The code expires in 15 minutes.</small>}
        </label>
        <button className="btn" disabled={pending}>{pending ? "Checking…" : "Confirm email"}{!pending && <Icon name="arrow" size={18} />}</button>
      </form>
      <form action={resend} className="alt">
        <input type="hidden" name="email" value={email} />
        Didn’t get it? Check spam, or <button className="link" disabled={resending} style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer" }}>{resending ? "sending…" : "Send a new code"}</button>
      </form>
      <p className="alt">Wrong address? <Link href="/register">Start again</Link> · <Link href="/login">Back to login</Link></p>
    </div>
  );
}
