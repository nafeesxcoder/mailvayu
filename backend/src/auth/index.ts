// Account rules. Plain functions with no web framework: the frontend passes in form values and the
// visitor's IP address, and turns the results into pages and cookies.
import { eq } from "drizzle-orm";
import * as z from "zod";
import { db } from "../db/index.ts";
import { emailTokens, members, sessions, users, workspaces } from "../db/schema.ts";
import { appUrl, sendAccountMail } from "../mail.ts";
import { hashPassword, verifyPassword } from "./crypto.ts";
import { allow, clearLimit } from "./rate-limit.ts";
import { createSession } from "./sessions.ts";
import { consumeToken, issueToken } from "./tokens.ts";

export { deleteExpired, endSession, userForSession } from "./sessions.ts";

export type Field = "name" | "email" | "password";
export type Input = Partial<Record<Field | "token", unknown>>;
export type Result = {
  error?: string;
  fields?: Partial<Record<Field, string>>;
  /** The emailed link is used up or expired, so trying again can't work. */
  deadLink?: boolean;
  /** Set when the form is finished and should be replaced by a message. */
  done?: { title: string; text: string };
};

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));
const password = z.string().min(8, "Use at least 8 characters").max(128, "Use 128 characters or fewer");
const token = z.string().catch("");
const registerSchema = z.object({ name: z.string().trim().min(1, "Enter your name").max(80, "Use 80 characters or fewer"), email, password });
const loginSchema = z.object({ email, password: z.string().min(1, "Enter your password").max(128, "Use 128 characters or fewer") });

const TOO_MANY = { error: "Too many attempts. Wait a few minutes, then try again." };

function invalid(error: z.ZodError): Result {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[String(issue.path[0])] ??= issue.message;
  return { fields };
}

async function sendVerification(user: { id: string; email: string }, registeredBefore = false) {
  const secret = await issueToken(user.id, "verify_email");
  await sendAccountMail({
    to: user.email, subject: "Confirm your email address", button: "Confirm email", url: appUrl(`/verify-email?token=${secret}`),
    text: registeredBefore
      ? "You already started an account with this address, so your first password still applies. Confirm the address, then log in. If you don’t remember that password, use “Forgot your password?” on the login page."
      : "Confirm this address to start using MailVanta.", after: "The link works once and expires in 24 hours. If you didn’t create an account, ignore this email.",
  });
}

export async function register(form: Input, ip: string): Promise<Result> {
  const parsed = registerSchema.safeParse(form);
  if (!parsed.success) return invalid(parsed.error);
  if (!(await allow("registerIp", ip))) return TOO_MANY;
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
      await sendVerification((created ?? existing)!, !created);
    }
  }
  return { done: { title: "Check your inbox", text: `We sent an email to ${input.email}. Open the link in it to finish setting up your account.` } };
}

type SignIn = Result & { session?: { token: string; expiresAt: Date } };

export async function login(form: Input, ip: string): Promise<SignIn> {
  const parsed = loginSchema.safeParse(form);
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  if (!(await allow("loginIp", ip)) || !(await allow("loginEmail", input.email))) return TOO_MANY;

  const [user] = await db.select({ id: users.id, email: users.email, hash: users.passwordHash, verified: users.emailVerifiedAt, disabled: users.disabledAt }).from(users).where(eq(users.email, input.email));
  if (!(await verifyPassword(input.password, user?.hash))) return { error: "That email and password don’t match an account." };
  await clearLimit("loginEmail", input.email);
  if (user.disabled) return { error: "This account has been blocked. Contact MailVanta support." };

  if (!user.verified) {
    if (await allow("mailTo", user.email)) await sendVerification(user);
    return { error: "Confirm your email address first. Open the newest link we sent to your inbox." };
  }
  return { session: await createSession(user.id) };
}

export async function verifyEmail(form: Input): Promise<Result> {
  const userId = await db.transaction(async (tx) => {
    const id = await consumeToken(tx, token.parse(form.token), "verify_email");
    if (id) await tx.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, id));
    return id;
  });
  if (!userId) return { deadLink: true, error: "This link was already used or has expired. If you’ve confirmed your email before, just log in. If not, logging in sends you a new link." };
  return { done: { title: "Email confirmed", text: "Your account is ready. Log in to open your workspace." } };
}

/** When `sendTo` is set, call sendResetLink(sendTo) after replying, so timing doesn't reveal whether the account exists. */
export async function forgotPassword(form: Input, ip: string): Promise<Result & { sendTo?: string }> {
  const parsed = z.object({ email }).safeParse(form);
  if (!parsed.success) return invalid(parsed.error);
  if (!(await allow("resetIp", ip))) return TOO_MANY;
  const address = parsed.data.email;
  return { sendTo: address, done: { title: "Check your inbox", text: `If ${address} has a MailVanta account, a reset link is on its way.` } };
}

export async function sendResetLink(address: string) {
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, address));
  if (!user || !(await allow("mailTo", address))) return;
  const secret = await issueToken(user.id, "reset_password");
  await sendAccountMail({
    to: address, subject: "Reset your password", button: "Choose a new password", url: appUrl(`/reset-password?token=${secret}`),
    text: "Use this link to choose a new MailVanta password.", after: "The link works once and expires in 1 hour. If you didn’t ask for this, ignore this email and your password stays the same.",
  });
}

/** Ends every existing session, then starts a new one for the person who just proved they own the inbox. */
export async function resetPassword(form: Input, ip: string): Promise<SignIn> {
  const parsed = z.object({ password }).safeParse(form);
  if (!parsed.success) return invalid(parsed.error);
  if (!(await allow("resetIp", ip))) return TOO_MANY;
  const passwordHash = await hashPassword(parsed.data.password);

  const user = await db.transaction(async (tx) => {
    const id = await consumeToken(tx, token.parse(form.token), "reset_password");
    if (!id) return null;
    // Opening the emailed link also proves they own the address.
    const [user] = await tx.update(users).set({ passwordHash, emailVerifiedAt: new Date() }).where(eq(users.id, id)).returning({ id: users.id, email: users.email });
    await tx.delete(sessions).where(eq(sessions.userId, id));
    await tx.delete(emailTokens).where(eq(emailTokens.userId, id));
    return user;
  });
  if (!user) return { error: "This link has expired or was already used. Request a new one." };
  await clearLimit("loginEmail", user.email);
  return { session: await createSession(user.id) };
}
