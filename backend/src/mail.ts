import nodemailer from "nodemailer";

const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);

function transport() {
  const host = process.env.SMTP_HOST;
  if (!host) throw new Error("SMTP_HOST is not set");
  // Safety catch: a real mail server is refused until someone turns it on deliberately.
  if (!LOCAL.has(host) && process.env.ALLOW_REAL_EMAIL !== "true") throw new Error("Real email is off. Set ALLOW_REAL_EMAIL=true to use this SMTP host.");
  const { SMTP_USER: user, SMTP_PASSWORD: pass } = process.env;
  const port = Number(process.env.SMTP_PORT ?? 587);
  return nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: !LOCAL.has(host), auth: user ? { user, pass } : undefined, connectionTimeout: 10_000 });
}

/** Links always use APP_URL, never the request's Host header, which an attacker can set. */
export function appUrl(path: string) {
  if (!process.env.APP_URL) throw new Error("APP_URL is not set");
  return new URL(path, process.env.APP_URL).href;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Either a button with a link, or a one-time `code` shown large. `heading` defaults to the subject. */
type AccountMail = { to: string; subject: string; heading?: string; text: string; after: string } & ({ button: string; url: string; code?: never } | { code: string; button?: never; url?: never });
type Message = { from: string; to: string; subject: string; text: string; html: string };

/** Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email). Works on hosts that block SMTP ports. */
async function sendWithResend(key: string, m: Message) {
  const res = await fetch(`${process.env.RESEND_API_URL ?? "https://api.resend.com"}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(`Resend refused the email (${res.status}): ${body?.message ?? res.statusText}`);
  }
}

/** Resend is only used with ALLOW_REAL_EMAIL=true, so a computer with the key but real email off keeps using the test inbox. */
async function deliver(m: Message) {
  const key = process.env.RESEND_API_KEY;
  if (key && process.env.ALLOW_REAL_EMAIL === "true") return sendWithResend(key, m);
  await transport().sendMail({ ...m, to: { name: "", address: m.to } });
}

export async function sendAccountMail({ to, subject, heading = subject, text, button, url, code, after }: AccountMail) {
  await deliver({
    from: process.env.MAIL_FROM ?? "MailVayu <no-reply@mailvayu.local>",
    to,
    subject,
    text: `${text}\n\n${code ? `Your code: ${code}` : `${button}: ${url}`}\n\n${after}\n\nMailVayu`,
    html: `<!doctype html><html lang="en"><body style="margin:0;padding:32px 16px;background:#f8fafc;font-family:Arial,sans-serif;color:#0f172a">
<div style="max-width:480px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px">
<img src="${esc(appUrl("/brand/logo-email.png"))}" alt="MailVayu" width="160" height="30" style="display:block;max-width:100%;height:auto;margin:0 0 24px;font-size:18px;font-weight:bold;color:#0A1D45">
<h1 style="margin:0 0 12px;font-size:22px">${esc(heading)}</h1><p style="line-height:1.6">${esc(text)}</p>
${code
  ? `<p style="margin:24px 0;padding:16px;background:#f1f5ff;border-radius:10px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px;font-family:'Courier New',monospace;color:#0A1D45">${esc(code)}</p>`
  : `<p style="margin:24px 0"><a href="${esc(url!)}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${esc(button!)}</a></p>`}
<p style="line-height:1.6;color:#64748b;font-size:14px">${esc(after)}</p></div></body></html>`,
  });
}
