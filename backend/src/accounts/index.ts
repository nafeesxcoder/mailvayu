// Sending accounts (email IDs). Every function takes the caller's workspace id and only touches that
// workspace's rows. Passwords are encrypted at rest and are never returned by any function here.
import { and, asc, count, eq, sql } from "drizzle-orm";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import * as z from "zod";
import { allow } from "../auth/rate-limit.ts";
import { db } from "../db/index.ts";
import { accountDaily, sendingAccounts, workspaces } from "../db/schema.ts";
import { PLANS, type PlanId } from "../plans.ts";
import { decrypt, encrypt } from "../secrets.ts";
import { canSend, NEEDS_PLAN } from "../billing/index.ts";
import { cleanAppPassword, senderName } from "./address.ts";
import { detectProvider, guessServers } from "./detect.ts";
import { checkMailServer, type Security } from "./network.ts";
import { accessToken, type OAuthProvider } from "./oauth.ts";

export type Provider = "gmail" | "outlook" | "yahoo" | "google_workspace" | "microsoft" | "zoho" | "custom";
export type Result = { error?: string; fields?: Record<string, string>; done?: string; id?: string };
type Form = Record<string, unknown>;

type Preset = {
  label: string; smtpHost: string; smtpPort: number; smtpSecurity: Security; imapHost: string; imapPort: number; imapSecurity: Security;
  /** Default daily limit: a safe start for a new address. */
  daily: number;
  /** The provider's own daily maximum. */
  maxDaily: number;
  help: string;
};

/**
 * Daily limits are kept low on purpose, so email IDs stay out of spam: about 100 a day for Gmail, 80 for Outlook.com and
 * Yahoo, 300 for business email. New IDs also warm up over two weeks (see warmupLimit). The default is the full limit.
 */
export const PRESETS: Record<Provider, Preset> = {
  gmail: { label: "Gmail", smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecurity: "ssl", imapHost: "imap.gmail.com", imapPort: 993, imapSecurity: "ssl", daily: 100, maxDaily: 100, help: "Turn on 2-Step Verification in your Google account, then create an App Password and paste it here. Your normal Gmail password won’t work." },
  outlook: { label: "Outlook.com / Hotmail", smtpHost: "smtp-mail.outlook.com", smtpPort: 587, smtpSecurity: "starttls", imapHost: "outlook.office365.com", imapPort: 993, imapSecurity: "ssl", daily: 80, maxDaily: 80, help: "If a Microsoft sign-in button is shown above, use it. Otherwise turn on two-step verification in your Microsoft account and create an App Password. Microsoft may refuse passwords for some personal accounts." },
  yahoo: { label: "Yahoo Mail", smtpHost: "smtp.mail.yahoo.com", smtpPort: 465, smtpSecurity: "ssl", imapHost: "imap.mail.yahoo.com", imapPort: 993, imapSecurity: "ssl", daily: 80, maxDaily: 80, help: "In your Yahoo account go to Account security → Generate app password, and paste that password here. Your normal Yahoo password won’t work." },
  google_workspace: { label: "Google Workspace (business Gmail)", smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecurity: "ssl", imapHost: "imap.gmail.com", imapPort: 993, imapSecurity: "ssl", daily: 300, maxDaily: 300, help: "Use an App Password. Your admin may need to allow App Passwords and IMAP in the Google Admin console." },
  microsoft: { label: "Microsoft 365 (business Outlook)", smtpHost: "smtp.office365.com", smtpPort: 587, smtpSecurity: "starttls", imapHost: "outlook.office365.com", imapPort: 993, imapSecurity: "ssl", daily: 300, maxDaily: 300, help: "Your admin must turn on “Authenticated SMTP” for this mailbox. If you use 2-step sign-in, create an App Password." },
  zoho: { label: "Zoho Mail", smtpHost: "smtp.zoho.in", smtpPort: 465, smtpSecurity: "ssl", imapHost: "imap.zoho.in", imapPort: 993, imapSecurity: "ssl", daily: 200, maxDaily: 200, help: "Turn on IMAP in Zoho Mail settings. Accounts outside India use smtp.zoho.com and imap.zoho.com. With 2-step sign-in, use an App Password." },
  custom: { label: "Other mail server (SMTP)", smtpHost: "", smtpPort: 587, smtpSecurity: "starttls", imapHost: "", imapPort: 993, imapSecurity: "ssl", daily: 200, maxDaily: 200, help: "Your email host lists these settings, usually under “SMTP” or “Email client setup”." },
};

/**
 * How many emails an email ID may send today, as SQL. A new ID (warmup_started_at set) sends 40% of its limit in its
 * first week and 70% in its second, then all of it. `a` is the sending_accounts alias in the query.
 */
export const warmupLimit = (a: string) => sql.raw(`(case
  when ${a}.warmup_started_at is null or ${a}.warmup_started_at < now() - interval '14 days' then ${a}.daily_limit
  when ${a}.warmup_started_at < now() - interval '7 days' then greatest(1, ceil(${a}.daily_limit * 0.7))::int
  else greatest(1, ceil(${a}.daily_limit * 0.4))::int end)`);

const uuidLike = z.uuid();
const port = z.coerce.number({ error: "Enter a port number" }).int("Enter a port number").min(1, "Enter a port number").max(65535, "Enter a port number");
const security = z.enum(["ssl", "starttls", "none"]).catch("ssl");
const host = z.string().trim().toLowerCase().max(253).regex(/^[a-z0-9.-]+$/, "Enter a server name like smtp.example.com");

const accountSchema = z.object({
  /** "auto" (the default) works out the provider from the address. */
  provider: z.enum(["auto", "gmail", "outlook", "yahoo", "google_workspace", "microsoft", "zoho", "custom"]).catch("auto"),
  /** "yes" (the default) when the ID has been in regular use for a month or more; "no" warms it up over two weeks. */
  inUse: z.enum(["yes", "no"]).catch("yes"),
  /** Optional: made from the address when left empty. */
  fromName: z.string().trim().max(80, "Use 80 characters or fewer").catch(""),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address")),
  username: z.string().trim().max(254).catch(""),
  password: z.string().max(500).catch(""),
  smtpHost: host.or(z.literal("")).catch(""), smtpPort: port.or(z.literal("")).catch(""), smtpSecurity: security,
  imapHost: host.or(z.literal("")).catch(""), imapPort: port.or(z.literal("")).catch(""), imapSecurity: security,
  /** Optional: the email ID's safe limit when left empty. */
  dailyLimit: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number({ error: "Enter a number" }).int("Enter a whole number").min(1, "Use at least 1").optional()),
});

function invalid(error: z.ZodError): Result {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[String(issue.path[0])] ??= issue.message;
  return { fields };
}

const publicColumns = {
  id: sendingAccounts.id, fromName: sendingAccounts.fromName, email: sendingAccounts.email, provider: sendingAccounts.provider,
  username: sendingAccounts.username, smtpHost: sendingAccounts.smtpHost, smtpPort: sendingAccounts.smtpPort, smtpSecurity: sendingAccounts.smtpSecurity,
  imapHost: sendingAccounts.imapHost, imapPort: sendingAccounts.imapPort, imapSecurity: sendingAccounts.imapSecurity,
  authType: sendingAccounts.authType, dailyLimit: sendingAccounts.dailyLimit, warmupStartedAt: sendingAccounts.warmupStartedAt, status: sendingAccounts.status, lastError: sendingAccounts.lastError,
  /** What the ID may send today: lower than dailyLimit while a new ID warms up. */
  todayLimit: sql<number>`${warmupLimit("sending_accounts")}`.mapWith(Number),
  checkedAt: sendingAccounts.checkedAt, createdAt: sendingAccounts.createdAt,
  imapError: sendingAccounts.imapError, imapSyncedAt: sendingAccounts.imapSyncedAt,
};
export type Account = Awaited<ReturnType<typeof listAccounts>>[number];

export async function listAccounts(workspaceId: string) {
  return db.select(publicColumns).from(sendingAccounts).where(eq(sendingAccounts.workspaceId, workspaceId)).orderBy(asc(sendingAccounts.createdAt));
}

/** The same daily slots the campaign worker reserves, including sends in progress. */
export async function accountsWithUsage(workspaceId: string) {
  const today = sql`(now() at time zone ${process.env.SEND_TIMEZONE || "Asia/Kolkata"})::date`;
  return db.select({
    id: sendingAccounts.id, email: sendingAccounts.email, fromName: sendingAccounts.fromName,
    provider: sendingAccounts.provider, status: sendingAccounts.status, imapHost: sendingAccounts.imapHost,
    lastError: sendingAccounts.lastError, dailyLimit: sendingAccounts.dailyLimit, todayLimit: publicColumns.todayLimit,
    used: sql<number>`coalesce(${accountDaily.sent}, 0)`,
  }).from(sendingAccounts)
    .leftJoin(accountDaily, and(eq(accountDaily.accountId, sendingAccounts.id), eq(accountDaily.day, today)))
    .where(eq(sendingAccounts.workspaceId, workspaceId)).orderBy(asc(sendingAccounts.createdAt));
}

export async function getAccount(workspaceId: string, id: string) {
  if (!uuidLike.safeParse(id).success) return null;
  const [row] = await db.select(publicColumns).from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, id)));
  return row ?? null;
}

export async function planUsage(workspaceId: string) {
  const [[ws], [{ n }]] = await Promise.all([
    db.select({ plan: workspaces.plan }).from(workspaces).where(eq(workspaces.id, workspaceId)),
    db.select({ n: count() }).from(sendingAccounts).where(eq(sendingAccounts.workspaceId, workspaceId)),
  ]);
  const plan = PLANS[(ws?.plan ?? "trial") as PlanId];
  return { plan, used: n, left: Math.max(0, plan.maxAccounts - n) };
}

/** The highest daily limit allowed for this provider on this plan. */
function dailyCap(provider: Provider, planId: PlanId) {
  return Math.min(PRESETS[provider].maxDaily, PLANS[planId].maxDailyPerAccount ?? Infinity);
}

/**
 * Fits the workspace's email IDs to a new plan. Moving to the trial caps each ID at the trial's daily limit;
 * moving off it raises IDs still at that cap to their provider's usual daily amount. Limits a user set
 * themselves (anything other than the trial cap) are left alone.
 */
export async function fitDailyLimits(workspaceId: string, planId: PlanId) {
  const cap = PLANS.trial.maxDailyPerAccount ?? 0;
  const own = PLANS[planId].maxDailyPerAccount;
  if (own !== null) {
    await db.update(sendingAccounts).set({ dailyLimit: sql`least(${sendingAccounts.dailyLimit}, ${own})` })
      .where(and(eq(sendingAccounts.workspaceId, workspaceId), sql`${sendingAccounts.dailyLimit} > ${own}`));
    return;
  }
  const usual = sql.join(Object.entries(PRESETS).map(([p, preset]) => sql`when ${p} then ${preset.daily}`), sql` `);
  await db.update(sendingAccounts).set({ dailyLimit: sql`(case ${sendingAccounts.provider} ${usual} else ${sendingAccounts.dailyLimit} end)` })
    .where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.dailyLimit, cap)));
}

/* ---------- connection checks ---------- */

export type Settings = { authType?: "password" | "oauth"; provider?: Provider; email: string; fromName: string; username: string; password: string; smtpHost: string; smtpPort: number; smtpSecurity: Security; imapHost: string | null; imapPort: number | null; imapSecurity: Security | null };

/** The login for a mail server: a password, or for Google and Microsoft sign-in a fresh access token. */
export async function credentials(s: Settings) {
  if (s.authType !== "oauth") return { user: s.username, pass: s.password };
  const provider: OAuthProvider = s.provider === "microsoft" ? "microsoft" : "google";
  return { user: s.username, accessToken: await accessToken(provider, s.password) };
}

export async function smtpTransport(s: Settings, address: string) {
  const login = await credentials(s);
  return nodemailer.createTransport({
    host: address, port: s.smtpPort, secure: s.smtpSecurity === "ssl", requireTLS: s.smtpSecurity === "starttls", ignoreTLS: s.smtpSecurity === "none",
    tls: { servername: s.smtpHost }, auth: "accessToken" in login ? { type: "OAuth2", user: login.user, accessToken: login.accessToken } : login,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000, logger: false, debug: false,
  });
}

/** Turns a mail server error into advice a person can act on. Never includes the password. */
export function explain(kind: "SMTP" | "IMAP", host: string, port: number, e: unknown, provider: Provider) {
  const err = e as { code?: string; responseCode?: number; authenticationFailed?: boolean; message?: string };
  const text = String(err.message ?? "");
  if (err.code === "EAUTH" || err.authenticationFailed || err.responseCode === 535 || /auth|credentials|password|login/i.test(text)) {
    return provider === "gmail" || provider === "google_workspace"
      ? `${kind}: Google rejected the login. Gmail needs an App Password (16 letters), not your normal password. Turn on 2-Step Verification, then create one at https://myaccount.google.com/apppasswords and paste it here.`
      : provider === "yahoo" ? `${kind}: Yahoo rejected the login. Yahoo needs an App Password, not your normal password: Yahoo account → Account security → Generate app password.`
      : provider === "outlook" ? `${kind}: Microsoft rejected the login. Use an App Password (Microsoft account → Security → Advanced security options → App passwords), or Sign in with Microsoft if it’s offered.`
      : `${kind}: the server rejected the username or password.`;
  }
  if (/wrong version number|ssl|tls|certificate/i.test(text) || err.code === "ETLS") return `${kind}: couldn’t start a secure connection to ${host}:${port}. Check the security setting (SSL or STARTTLS) matches the port.`;
  if (err.code === "ENOTFOUND" || err.code === "EDNS") return `${kind}: the server ${host} doesn’t exist. Check the spelling.`;
  if (err.code === "ETIMEDOUT" || err.code === "ECONNREFUSED" || err.code === "EHOSTUNREACH" || err.code === "ENETUNREACH" || err.code === "CONNECT_TIMEOUT")
    return `${kind}: couldn’t connect to ${host}:${port} (${err.code}). Check the server name, port and security setting.`;
  // Anything else happened after connecting, such as the mail server closing the connection or refusing a command.
  // Its own words are passed on (they never contain the password), so the real reason is visible.
  const said = String((e as { responseText?: string }).responseText ?? text).replace(/\s+/g, " ").trim().slice(0, 160);
  return said ? `${kind}: ${host} stopped the connection: “${said}”. Try again in a few minutes.` : `${kind}: couldn’t connect to ${host}:${port}. Check the server name, port and security setting.`;
}

/** Logs in to SMTP and, if set, IMAP. Returns a message for the person, or null when both work. Sends nothing. */
async function verify(s: Settings, provider: Provider): Promise<string | null> {
  const smtp = await checkMailServer(s.smtpHost, s.smtpPort, "smtp");
  if (smtp.error) return `SMTP: ${smtp.error}`;
  try {
    await (await smtpTransport(s, smtp.address!)).verify();
  } catch (e) {
    return explain("SMTP", s.smtpHost, s.smtpPort, e, provider);
  }
  if (s.imapHost && s.imapPort) {
    const imap = await checkMailServer(s.imapHost, s.imapPort, "imap");
    if (imap.error) return `IMAP: ${imap.error}`;
    const client = new ImapFlow({
      host: imap.address!, port: s.imapPort, secure: s.imapSecurity === "ssl", doSTARTTLS: s.imapSecurity === "starttls" ? true : s.imapSecurity === "none" ? false : undefined,
      servername: s.imapHost, auth: await credentials(s), logger: false, connectionTimeout: 10_000, greetingTimeout: 10_000,
    });
    client.on("error", () => {});
    try {
      await client.connect();
      await client.logout();
    } catch (e) {
      client.close();
      return explain("IMAP", s.imapHost, s.imapPort, e, provider);
    }
  }
  return null;
}

/* ---------- connect, edit, remove ---------- */

/** Connects a new email ID, or edits one when form.id is set. The login is checked before anything is saved. */
/** `ownerName` (the signed-in person) is the sender name when none is given and the address isn't a name. */
export async function saveAccount(workspaceId: string, form: Form, ownerName?: string | null): Promise<Result> {
  const parsed = accountSchema.safeParse(form);
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  const id = typeof form.id === "string" && form.id ? form.id : null;
  if (id && !uuidLike.safeParse(id).success) return { error: "This email ID no longer exists." };
  const existing = id ? (await db.select({ passwordEnc: sendingAccounts.passwordEnc, authType: sendingAccounts.authType, warmupStartedAt: sendingAccounts.warmupStartedAt }).from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, id))))[0] : null;
  if (id && !existing) return { error: "This email ID no longer exists." };

  // Only the address and password are needed: the provider comes from the address (or its domain's MX records),
  // and for other hosts the usual smtp./imap./mail. servers are tried.
  const provider: Provider = input.provider === "auto" ? (await detectProvider(input.email)) ?? "custom" : input.provider;
  const guessed = input.provider === "auto" && provider === "custom" ? await guessServers(input.email) : null;
  if (input.provider === "auto" && provider === "custom" && !guessed) {
    return { error: "We couldn’t find this email’s mail server. Open Advanced settings, choose where it’s hosted, or enter its server details.", fields: { provider: "Choose where this email is hosted" } };
  }
  const preset = PRESETS[provider];
  const custom = provider === "custom";
  const server = guessed ?? {
    smtpHost: input.smtpHost, smtpPort: input.smtpPort ? Number(input.smtpPort) : 0, smtpSecurity: input.smtpSecurity,
    imapHost: input.imapHost || null, imapPort: input.imapHost ? Number(input.imapPort) : null, imapSecurity: input.imapHost ? input.imapSecurity : null,
  };
  const settings: Settings = {
    email: input.email, fromName: input.fromName || senderName(input.email, ownerName),
    username: input.username || input.email,
    authType: existing?.authType ?? "password", provider,
    // Leaving the password empty while editing keeps the saved one.
    password: cleanAppPassword(input.password) || (existing ? decrypt(existing.passwordEnc) : ""),
    smtpHost: custom ? server.smtpHost : preset.smtpHost,
    smtpPort: custom ? server.smtpPort : preset.smtpPort,
    smtpSecurity: custom ? server.smtpSecurity : preset.smtpSecurity,
    imapHost: custom ? server.imapHost : preset.imapHost,
    imapPort: custom ? server.imapPort : preset.imapPort,
    imapSecurity: custom ? server.imapSecurity : preset.imapSecurity,
  };
  if (!settings.password) return { fields: { password: "Enter the password or App Password" } };
  if (custom && !guessed && !settings.smtpHost) return { fields: { smtpHost: "Enter the SMTP server" } };
  if (custom && !guessed && !input.smtpPort) return { fields: { smtpPort: "Enter the SMTP port" } };
  if (custom && !guessed && settings.imapHost && !input.imapPort) return { fields: { imapPort: "Enter the IMAP port" } };

  const { plan } = await planUsage(workspaceId);
  const cap = dailyCap(provider, plan.id);
  const dailyLimit = input.dailyLimit ?? Math.min(preset.daily, cap);
  if (dailyLimit > cap) {
    return { fields: { dailyLimit: plan.maxDailyPerAccount && plan.maxDailyPerAccount < preset.maxDaily ? `The ${plan.name} plan allows up to ${cap} a day per email ID.` : `${preset.label} allows about ${cap.toLocaleString("en-US")} a day. Use ${cap.toLocaleString("en-US")} or less.` } };
  }
  if (!id && !(await canSend(workspaceId))) return { error: NEEDS_PLAN };
  if (!id && !(await allow("accountCheck", workspaceId))) return { error: "Too many connection attempts. Wait a few minutes, then try again." };

  const problem = await verify(settings, provider);
  if (problem) return { error: guessed ? `${problem} We tried ${settings.smtpHost}; if that isn’t right, enter the server details under Advanced settings.` : problem };

  const values = {
    fromName: settings.fromName, email: settings.email, provider, username: settings.username, passwordEnc: encrypt(settings.password),
    smtpHost: settings.smtpHost, smtpPort: settings.smtpPort, smtpSecurity: settings.smtpSecurity,
    imapHost: settings.imapHost, imapPort: settings.imapPort, imapSecurity: settings.imapSecurity,
    dailyLimit, status: "active" as const, lastError: null, checkedAt: new Date(),
    // Saying "new" starts (or keeps) the two-week warm-up; saying "in use" ends it.
    warmupStartedAt: input.inUse === "no" ? (existing?.warmupStartedAt ?? new Date()) : null,
    ...(existing?.authType === "oauth" ? { passwordEnc: existing.passwordEnc, provider: undefined, smtpHost: undefined, smtpPort: undefined, smtpSecurity: undefined, imapHost: undefined, imapPort: undefined, imapSecurity: undefined, username: undefined } : {}),
  };
  try {
    return await db.transaction(async (tx) => {
      if (id) {
        const [row] = await tx.update(sendingAccounts).set(values).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, id))).returning({ id: sendingAccounts.id });
        return row ? { id: row.id, done: `${settings.email} is saved and working.` } : { error: "This email ID no longer exists." };
      }
      // Lock the workspace row so two tabs can't both slip past the plan limit.
      const [ws] = await tx.select({ plan: workspaces.plan }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
      const [{ n }] = await tx.select({ n: count() }).from(sendingAccounts).where(eq(sendingAccounts.workspaceId, workspaceId));
      const limit = PLANS[ws.plan as PlanId];
      if (n >= limit.maxAccounts) return { error: `The ${limit.name} plan allows ${limit.maxAccounts} email IDs, and you’ve connected ${n}. Upgrade your plan to add more.` };
      const [row] = await tx.insert(sendingAccounts).values({ ...values, workspaceId }).returning({ id: sendingAccounts.id });
      return { id: row.id, done: `${settings.email} is connected and working.` };
    });
  } catch (e) {
    const code = (e as { cause?: { code?: string }; code?: string }).cause?.code ?? (e as { code?: string }).code;
    if (code === "23505") return { fields: { email: "This email ID is already connected." } };
    throw e;
  }
}

async function loadSettings(workspaceId: string, id: unknown) {
  if (!uuidLike.safeParse(id).success) return null;
  const [row] = await db.select().from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, id as string)));
  return row ? { row, settings: { ...row, password: decrypt(row.passwordEnc) } as Settings } : null;
}

/** Logs in again and records whether the ID works. */
export async function recheckAccount(workspaceId: string, id: unknown): Promise<Result> {
  const found = await loadSettings(workspaceId, id);
  if (!found) return { error: "This email ID no longer exists." };
  if (!(await allow("accountCheck", workspaceId))) return { error: "Too many connection attempts. Wait a few minutes, then try again." };
  const problem = await verify(found.settings, found.row.provider);
  await db.update(sendingAccounts).set({
    lastError: problem, checkedAt: new Date(),
    status: problem ? "error" : found.row.status === "paused" ? "paused" : "active",
  }).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, found.row.id)));
  return problem ? { error: problem } : { done: `${found.row.email} is working.` };
}

const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);
/** Development safety catch: real mail servers only send when ALLOW_REAL_EMAIL=true. */
export const canSendThrough = (smtpHost: string) => LOCAL.has(smtpHost) || process.env.ALLOW_REAL_EMAIL === "true";

/** Sends one short test email through this ID. */
export async function sendTestEmail(workspaceId: string, id: unknown, to: unknown): Promise<Result> {
  const address = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address")).safeParse(to);
  if (!address.success) return { fields: { to: "Enter a valid email address" } };
  const found = await loadSettings(workspaceId, id);
  if (!found) return { error: "This email ID no longer exists." };
  // Safety catch for development: real mail servers only send when switched on deliberately.
  if (!canSendThrough(found.settings.smtpHost)) {
    return { error: "Sending through real mail servers is switched off on this computer, so nothing was sent. The login check above already worked. To send for real, set ALLOW_REAL_EMAIL=true in backend/.env and restart." };
  }
  if (!(await allow("testSend", workspaceId))) return { error: "You’ve sent a lot of test emails. Wait a while, then try again." };
  const server = await checkMailServer(found.settings.smtpHost, found.settings.smtpPort, "smtp");
  if (server.error) return { error: `SMTP: ${server.error}` };
  try {
    await (await smtpTransport(found.settings, server.address!)).sendMail({
      from: { name: found.settings.fromName, address: found.settings.email }, to: address.data,
      subject: "MailVayu test email",
      text: `This is a test from MailVayu.\n\nIt was sent through ${found.settings.email}, so this email ID can send campaigns.`,
    });
  } catch (e) {
    const problem = explain("SMTP", found.settings.smtpHost, found.settings.smtpPort, e, found.row.provider);
    await db.update(sendingAccounts).set({ status: "error", lastError: problem, checkedAt: new Date() }).where(eq(sendingAccounts.id, found.row.id));
    return { error: problem };
  }
  return { done: `Test email sent to ${address.data}. Check that inbox, including the spam folder.` };
}

export async function setPaused(workspaceId: string, id: unknown, paused: boolean) {
  if (!uuidLike.safeParse(id).success) return false;
  const rows = await db.update(sendingAccounts).set({ status: paused ? "paused" : sql`case when ${sendingAccounts.lastError} is null then 'active'::account_status else 'error'::account_status end` })
    .where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, id as string))).returning({ id: sendingAccounts.id });
  return rows.length > 0;
}

export async function removeAccount(workspaceId: string, id: unknown) {
  if (!uuidLike.safeParse(id).success) return false;
  const rows = await db.delete(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.id, id as string))).returning({ id: sendingAccounts.id });
  return rows.length > 0;
}

/* ---------- Google and Microsoft sign-in ---------- */

/** Test servers for the sign-in providers, honoured only where local mail servers are allowed (tests). */
function oauthServers(provider: "gmail" | "microsoft") {
  const host = process.env.ALLOW_LOCAL_MAIL_SERVERS === "true" ? process.env.OAUTH_TEST_MAIL_HOST : undefined;
  const p = PRESETS[provider];
  return host
    ? { smtpHost: host, smtpPort: Number(process.env.OAUTH_TEST_SMTP_PORT), smtpSecurity: "none" as Security, imapHost: host, imapPort: Number(process.env.OAUTH_TEST_IMAP_PORT), imapSecurity: "none" as Security }
    : { smtpHost: p.smtpHost, smtpPort: p.smtpPort, smtpSecurity: p.smtpSecurity, imapHost: p.imapHost, imapPort: p.imapPort, imapSecurity: p.imapSecurity };
}

/** Saves an email ID signed in with Google or Microsoft, after checking it can log in. Reconnecting updates it. */
export async function saveOAuthAccount(workspaceId: string, oauth: "google" | "microsoft", input: { email: string; refreshToken: string; fromName: string }): Promise<Result> {
  const provider: Provider = oauth === "google" ? "gmail" : "microsoft";
  const servers = oauthServers(provider);
  const settings: Settings = { authType: "oauth", provider, email: input.email, fromName: input.fromName, username: input.email, password: input.refreshToken, ...servers };
  const [existing] = await db.select({ id: sendingAccounts.id }).from(sendingAccounts).where(and(eq(sendingAccounts.workspaceId, workspaceId), eq(sendingAccounts.email, input.email)));
  if (!existing && !(await canSend(workspaceId))) return { error: NEEDS_PLAN };
  const problem = await verify(settings, provider);
  if (problem) return { error: problem };
  const values = { fromName: input.fromName, email: input.email, provider, authType: "oauth" as const, username: input.email, passwordEnc: encrypt(input.refreshToken), ...servers, status: "active" as const, lastError: null, checkedAt: new Date() };
  if (existing) {
    await db.update(sendingAccounts).set(values).where(eq(sendingAccounts.id, existing.id));
    return { id: existing.id, done: `${input.email} is reconnected.` };
  }
  return db.transaction(async (tx) => {
    const [ws] = await tx.select({ plan: workspaces.plan }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
    const [{ n }] = await tx.select({ n: count() }).from(sendingAccounts).where(eq(sendingAccounts.workspaceId, workspaceId));
    const limit = PLANS[ws.plan as PlanId];
    if (n >= limit.maxAccounts) return { error: `The ${limit.name} plan allows ${limit.maxAccounts} email IDs, and you’ve connected ${n}. Upgrade your plan to add more.` };
    const [row] = await tx.insert(sendingAccounts).values({ ...values, workspaceId, dailyLimit: Math.min(PRESETS[provider].daily, PLANS[ws.plan as PlanId].maxDailyPerAccount ?? Infinity) }).returning({ id: sendingAccounts.id });
    return { id: row.id, done: `${input.email} is connected with ${oauth === "google" ? "Google" : "Microsoft"}.` };
  });
}
