"use client";
import Link from "next/link";
import { Icon } from "./Icon";
import { useActionState, useState, type ReactNode } from "react";
import { forgotPassword, login, register, resetPassword, verifyEmail, type FormState } from "@/lib/auth/actions";

type Mode = "login" | "register" | "forgot" | "reset" | "verify";

const copy = {
  login: { action: login, title: "Log in to MailVanta", button: "Log in", busy: "Logging in…" },
  register: { action: register, title: "Create your account", button: "Create account", busy: "Creating account…" },
  forgot: { action: forgotPassword, title: "Reset your password", button: "Send reset link", busy: "Sending…" },
  reset: { action: resetPassword, title: "Choose a new password", button: "Save password", busy: "Saving…" },
  verify: { action: verifyEmail, title: "Confirm your email", button: "Confirm email", busy: "Confirming…" },
} satisfies Record<Mode, { action: (s: FormState, f: FormData) => Promise<FormState>; title: string; button: string; busy: string }>;

export function AuthForm({ mode, token, notice, next }: { mode: Mode; token?: string; notice?: string; next?: string }) {
  const { action, title, button, busy } = copy[mode];
  const [state, submit, pending] = useActionState(action, {});
  const [shown, setShown] = useState(false);

  if (state.done) return (
    <div className="form" role="status">
      <h1>{state.done.title}</h1>
      <p>{state.done.text}</p>
      <Link className="btn" href="/login">Go to login</Link>
    </div>
  );

  // Offer login instead of a button that can't work any more.
  if (state.deadLink) return (
    <div className="form" role="alert">
      <h1>This link can’t be used</h1>
      <p>{state.error}</p>
      <Link className="btn" href="/login">Go to login</Link>
    </div>
  );

  const field = (name: "name" | "email" | "password") => ({
    name, required: true, "aria-invalid": state.fields?.[name] ? true : undefined, "aria-describedby": state.fields?.[name] ? `${name}-error` : undefined,
  });
  const problem = (name: "name" | "email" | "password") => state.fields?.[name] && <small className="error" id={`${name}-error`}>{state.fields[name]}</small>;
  const isNew = mode === "register" || mode === "reset";

  return (
    <form className="form" action={submit}>
      <header>
        <h1>{title}</h1>
        {mode === "login" && <p>Welcome back. Log in to your workspace.</p>}
        {mode === "register" && <p>Set up your workspace to start sending campaigns.</p>}
        {mode === "forgot" && <p>Enter your account email and we’ll send you a link.</p>}
        {mode === "verify" && <p>One click and your account is ready.</p>}
      </header>
      {notice && !state.error && <p className="notice" role="status">{notice}</p>}
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      {token && <input type="hidden" name="token" value={token} />}
      {next && <input type="hidden" name="next" value={next} />}
      {mode === "register" && <label>Full name<input {...field("name")} maxLength={80} placeholder="Your full name" autoComplete="name" defaultValue={state.values?.name} />{problem("name")}</label>}
      {(mode === "login" || mode === "register" || mode === "forgot") && <label>Work email<input {...field("email")} type="email" placeholder="you@company.com" autoComplete="email" defaultValue={state.values?.email} />{problem("email")}</label>}
      {mode !== "forgot" && mode !== "verify" && (
        <div className="field">
          <div className="between">
            <label htmlFor="password">{mode === "reset" ? "New password" : "Password"}</label>
            {mode === "login" && <Link className="link" href="/forgot-password">Forgot password?</Link>}
          </div>
          <div className="password">
            <input {...field("password")} id="password" placeholder={isNew ? "Create a password" : "Enter your password"} type={shown ? "text" : "password"} minLength={isNew ? 8 : undefined} maxLength={128} autoComplete={isNew ? "new-password" : "current-password"} />
            <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}><Icon name={shown ? "eyeOff" : "eye"} /></button>
          </div>
          {problem("password") || (isNew && <small>At least 8 characters</small>)}
        </div>
      )}
      <button className="btn" disabled={pending}>{pending ? busy : button}{!pending && <Icon name="arrow" size={18} />}</button>
      {mode === "login" && <Alt>New to MailVanta? <Link href="/register">Create an account</Link></Alt>}
      {mode === "register" && <Alt>Already have an account? <Link href="/login">Log in</Link></Alt>}
      {mode === "reset" && <Alt>Link not working? <Link href="/forgot-password">Request a new one</Link></Alt>}
      {(mode === "forgot" || mode === "verify") && <Alt><Link href="/login">Back to login</Link></Alt>}
    </form>
  );
}

const Alt = ({ children }: { children: ReactNode }) => <p className="alt">{children}</p>;
