"use server";
import * as auth from "@mailvanta/backend/auth";
import { headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { endSession, startSession } from "./session";

export type FormState = auth.Result & { values?: { name?: string; email?: string } };

/**
 * The last X-Forwarded-For entry is the one added by the proxy nearest to the app; earlier ones can be forged.
 * With no proxy in front, the whole header can be forged, which is why logins are also limited per email.
 */
async function clientIp() {
  return (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

/** Logs only an error code: database errors carry query values such as emails and password hashes. */
function logFailure(where: string, e: unknown) {
  const err = e as { code?: string; cause?: { code?: string }; name?: string };
  console.error(`${where} failed:`, err.cause?.code ?? err.code ?? err.name ?? "unknown");
}

/** Runs one form: hands its fields to the backend and keeps what was typed (never the password) if it has to be shown again. */
async function submit(where: string, form: FormData, run: (input: auth.Input, ip: string) => Promise<auth.Result>): Promise<FormState> {
  const input = Object.fromEntries(form) as auth.Input;
  const typed = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const values = { name: typed(input.name, 80), email: typed(input.email, 254) };
  try {
    const { error, fields, deadLink, done, notice } = await run(input, await clientIp());
    return done ? { done } : { error, fields, deadLink, notice, values };
  } catch (e) {
    unstable_rethrow(e); // let redirect() through
    logFailure(where, e);
    return { error: "Something went wrong on our side. Please try again.", values };
  }
}

/** The page where the emailed 6-digit code is typed in. */
function toCodePage(email: string, next?: unknown): never {
  const query = new URLSearchParams({ email });
  if (typeof next === "string" && next) query.set("next", next);
  redirect(`/verify-email?${query}`);
}

export async function register(_: FormState, form: FormData) {
  return submit("Register", form, async (input, ip) => {
    const result = await auth.register(input, ip);
    return result.verify ? toCodePage(result.verify) : result;
  });
}

/** Opens the dashboard if the backend started a session, otherwise shows its message on the form. */
/** Only paths inside the app, never another site ("//evil.example" or "https://..."). */
function safeNext(value: unknown, fallback: string) {
  return typeof value === "string" && /^\/(invite|dashboard|inbox|campaigns|contacts|accounts|billing|settings|team|admin)([/?]|$)/.test(value) && !value.startsWith("//") ? value : fallback;
}

async function enter({ session, ...result }: Awaited<ReturnType<typeof auth.login>>, next?: unknown) {
  if (result.verify) toCodePage(result.verify, next);
  if (!session) return result;
  await startSession(session);
  after(() => auth.deleteExpired().catch((e) => logFailure("Cleanup", e)));
  // The owner lands on the admin panel; everyone else on their workspace.
  const user = await auth.userForSession(session.token);
  redirect(safeNext(next, user?.isPlatformAdmin ? "/admin" : "/dashboard"));
}

export async function login(_: FormState, form: FormData) {
  return submit("Login", form, async (input, ip) => enter(await auth.login(input, ip), form.get("next")));
}

export async function logout() {
  await endSession();
  redirect("/login");
}

export async function verifyEmail(_: FormState, form: FormData) {
  return submit("Verify email", form, async (input, ip) => enter(await auth.verifyEmail(input, ip), form.get("next")));
}

export async function resendCode(_: FormState, form: FormData) {
  return submit("Resend code", form, async (input, ip) => {
    const { sendTo, ...result } = await auth.resendCode(input, ip);
    if (sendTo) after(() => auth.sendCode(sendTo).catch((e) => logFailure("Sign-up code email", e)));
    return result;
  });
}

function sendResetLater(sendTo?: string) {
  if (sendTo) after(() => auth.sendResetCode(sendTo).catch((e) => logFailure("Password reset email", e)));
}

export async function forgotPassword(_: FormState, form: FormData) {
  return submit("Forgot password", form, async (input, ip) => {
    const { sendTo, reset, ...result } = await auth.forgotPassword(input, ip);
    sendResetLater(sendTo);
    if (reset) redirect(`/reset-password?${new URLSearchParams({ email: reset })}`);
    return result;
  });
}

export async function resendResetCode(_: FormState, form: FormData) {
  return submit("Resend reset code", form, async (input, ip) => {
    const { sendTo, ...result } = await auth.resendResetCode(input, ip);
    sendResetLater(sendTo);
    return result;
  });
}

export async function resetPassword(_: FormState, form: FormData) {
  return submit("Reset password", form, async (input, ip) => enter(await auth.resetPassword(input, ip)));
}
