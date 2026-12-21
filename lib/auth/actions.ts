"use server";
import { eq } from "drizzle-orm";
import { redirect, unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import * as z from "zod";
import { db } from "@/lib/db";
import { emailTokens, members, sessions, users, workspaces } from "@/lib/db/schema";
import { appUrl, sendAccountMail } from "@/lib/mail";
import { hashPassword, verifyPassword } from "./crypto";
import { allow, clearLimit, clientIp } from "./rate-limit";
import { createSession, deleteExpired, endSession } from "./session";
import { consumeToken, issueToken } from "./tokens";

export type FormState = {
  error?: string;
  fields?: Partial<Record<"name" | "email" | "password", string>>;
  values?: { name?: string; email?: string };
  /** Set when the form is finished and should be replaced by a message. */
  done?: { title: string; text: string };
};

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));
const password = z.string().min(8, "Use at least 8 characters").max(128, "Use 128 characters or fewer");
const registerSchema = z.object({ name: z.string().trim().min(1, "Enter your name").max(80, "Use 80 characters or fewer"), email, password });
const loginSchema = z.object({ email, password: z.string().min(1, "Enter your password").max(128, "Use 128 characters or fewer") });

const TOO_MANY = "Too many attempts. Wait a few minutes, then try again.";
const BAD_LINK = "This link has expired or was already used. Request a new one.";

const text = (form: FormData, key: string) => { const v = form.get(key); return typeof v === "string" ? v : ""; };
const values = (form: FormData) => ({ name: text(form, "name").slice(0, 80), email: text(form, "email").slice(0, 254) });

function invalid(error: z.ZodError, form: FormData): FormState {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[String(issue.path[0])] ??= issue.message;
  return { fields, values: values(form) };
}

/** Logs only an error code: database errors carry query values such as emails and password hashes. */
function failed(where: string, e: unknown) {
  const err = e as { code?: string; cause?: { code?: string }; name?: string };
  console.error(`${where} failed:`, err.cause?.code ?? err.code ?? err.name ?? "unknown");
}

async function guarded(where: string, form: FormData, run: () => Promise<FormState>): Promise<FormState> {
  try {
    return await run();
  } catch (e) {
    unstable_rethrow(e); // let redirect() through
    failed(where, e);
    return { error: "Something went wrong on our side. Please try again.", values: values(form) };
  }
}

async function sendVerification(user: { id: string; email: string }) {
  const token = await issueToken(user.id, "verify_email");
  await sendAccountMail({
    to: user.email, subject: "Confirm your email address", button: "Confirm email", url: appUrl(`/verify-email?token=${token}`),
    text: "Confirm this address to start using MailVanta.", after: "The link works once and expires in 24 hours. If you didn’t create an account, ignore this email.",
  });
}

export async function register(_: FormState, form: FormData): Promise<FormState> {
  return guarded("Register", form, async () => {
    const parsed = registerSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return invalid(parsed.error, form);
    if (!(await allow("registerIp", await clientIp()))) return { error: TOO_MANY, values: values(form) };
    const input = parsed.data;
    const passwordHash = await hashPassword(input.password);

    const created = await db.transaction(async (tx) => {
      const [user] = await tx.insert(users).values({ name: input.name, email: input.email, passwordHash })
        .onConflictDoNothing({ target: users.email }).returning({ id: users.id, email: users.email });
      if (!user) return null;
      const [workspace] = await tx.insert(workspaces).values({ name: `${input.name}’s workspace` }).returning({ id: workspaces.id });
      await tx.insert(members).values({ workspaceId: workspace.id, userId: user.id, role: "owner" });
      return user;
    });

    // The reply is the same whether or not the address was taken, so this form can't be used to look up customers.
    if (await allow("mailTo", input.email)) {
      const [existing] = created ? [] : await db.select({ id: users.id, email: users.email, verified: users.emailVerifiedAt }).from(users).where(eq(users.email, input.email));
      if (existing?.verified) {
        await sendAccountMail({
          to: existing.email, subject: "You already have a MailVanta account", button: "Log in", url: appUrl("/login"),
          text: "Someone tried to create an account with this address, but you already have one.", after: "If you forgot your password, you can reset it from the login page. If this wasn’t you, ignore this email.",
        });
      } else if (created ?? existing) {
        await sendVerification((created ?? existing)!);
      }
    }
    return { done: { title: "Check your inbox", text: `We sent an email to ${input.email}. Open the link in it to finish setting up your account.` } };
  });
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  return guarded("Login", form, async () => {
    const parsed = loginSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return invalid(parsed.error, form);
    const input = parsed.data;
    const allowed = (await allow("loginIp", await clientIp())) && (await allow("loginEmail", input.email));
    if (!allowed) return { error: TOO_MANY, values: values(form) };

    const [user] = await db.select({ id: users.id, email: users.email, hash: users.passwordHash, verified: users.emailVerifiedAt }).from(users).where(eq(users.email, input.email));
    if (!(await verifyPassword(input.password, user?.hash))) return { error: "That email and password don’t match an account.", values: values(form) };
    await clearLimit("loginEmail", input.email);

    if (!user.verified) {
      if (await allow("mailTo", user.email)) await sendVerification(user);
      return { error: "Confirm your email address first. Open the newest link we sent to your inbox.", values: values(form) };
    }
    await createSession(user.id);
    after(() => deleteExpired().catch((e) => failed("Cleanup", e)));
    redirect("/dashboard");
  });
}

export async function logout() {
  await endSession();
  redirect("/login");
}

export async function verifyEmail(_: FormState, form: FormData): Promise<FormState> {
  return guarded("Verify email", form, async () => {
    const userId = await db.transaction(async (tx) => {
      const id = await consumeToken(tx, text(form, "token"), "verify_email");
      if (id) await tx.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, id));
      return id;
    });
    if (!userId) return { error: "This link has expired or was already used. Log in to get a new one." };
    return { done: { title: "Email confirmed", text: "Your account is ready. Log in to open your workspace." } };
  });
}

export async function forgotPassword(_: FormState, form: FormData): Promise<FormState> {
  return guarded("Forgot password", form, async () => {
    const parsed = z.object({ email }).safeParse(Object.fromEntries(form));
    if (!parsed.success) return invalid(parsed.error, form);
    const address = parsed.data.email;
    if (!(await allow("resetIp", await clientIp()))) return { error: TOO_MANY, values: values(form) };

    // Looked up and sent after the reply, so its timing doesn't reveal whether the account exists.
    after(async () => {
      try {
        const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, address));
        if (!user || !(await allow("mailTo", address))) return;
        const token = await issueToken(user.id, "reset_password");
        await sendAccountMail({
          to: address, subject: "Reset your password", button: "Choose a new password", url: appUrl(`/reset-password?token=${token}`),
          text: "Use this link to choose a new MailVanta password.", after: "The link works once and expires in 1 hour. If you didn’t ask for this, ignore this email and your password stays the same.",
        });
      } catch (e) { failed("Password reset email", e); }
    });
    return { done: { title: "Check your inbox", text: `If ${address} has a MailVanta account, a reset link is on its way.` } };
  });
}

export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  return guarded("Reset password", form, async () => {
    const parsed = z.object({ password }).safeParse(Object.fromEntries(form));
    if (!parsed.success) return invalid(parsed.error, form);
    if (!(await allow("resetIp", await clientIp()))) return { error: TOO_MANY };
    const passwordHash = await hashPassword(parsed.data.password);

    const address = await db.transaction(async (tx) => {
      const id = await consumeToken(tx, text(form, "token"), "reset_password");
      if (!id) return null;
      // Opening the emailed link also proves they own the address.
      const [user] = await tx.update(users).set({ passwordHash, emailVerifiedAt: new Date() }).where(eq(users.id, id)).returning({ email: users.email });
      await tx.delete(sessions).where(eq(sessions.userId, id));
      await tx.delete(emailTokens).where(eq(emailTokens.userId, id));
      return user.email;
    });
    if (!address) return { error: BAD_LINK };
    await clearLimit("loginEmail", address);
    return { done: { title: "Password changed", text: "You’ve been logged out everywhere. Log in with your new password." } };
  });
}
