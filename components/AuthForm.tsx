"use client";
import Link from "next/link";
import { useState } from "react";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const [submitted, setSubmitted] = useState(false);
  const isNew = mode === "register";
  return (
    <form className="form" method="post" onSubmit={(e) => { e.preventDefault(); setSubmitted(true); }}>
      <h1>{isNew ? "Create your account" : "Log in to MailVanta"}</h1>
      {isNew && <label>Full name<input name="name" autoComplete="name" required /></label>}
      <label>Work email<input name="email" type="email" autoComplete="email" required /></label>
      <label>Password<input name="password" type="password" minLength={8} autoComplete={isNew ? "new-password" : "current-password"} required />{isNew && <small>At least 8 characters</small>}</label>
      <button className="btn">{isNew ? "Create account" : "Log in"}</button>
      {/* TODO: connect to a real auth backend. Nothing typed here is sent or stored. */}
      {submitted && <p className="notice" role="status">Accounts aren’t connected yet, so nothing was saved. <Link href="/dashboard">Open the preview dashboard</Link></p>}
      <p className="alt">{isNew ? "Already have an account?" : "New to MailVanta?"} <Link href={isNew ? "/login" : "/register"}>{isNew ? "Log in" : "Create an account"}</Link></p>
    </form>
  );
}
