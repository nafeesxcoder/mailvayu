// Builds the email a recipient gets: personalised text (and the button older campaigns have), the sender's postal
// address and an unsubscribe link in every message, plus the headers mail apps use for one-click unsubscribe.
import { clickLink, openPixel, unsubscribeOneClick, unsubscribePage } from "./links.ts";

export type Content = { subject: string; heading: string; body: string; buttonText: string; buttonUrl: string; trackOpens: boolean; trackClicks: boolean };
export type Person = { id: string; email: string; firstName: string; lastName: string; company: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Web addresses written in the message become links, as Gmail does. Not tracked: they go straight to the page. */
const linkify = (escaped: string) => escaped.replace(/\bhttps?:\/\/[^\s<]+/g, (url) => {
  const end = url.match(/(?:[.,:!?)]|&#39;|&#34;)+$/)?.[0] ?? "";
  const link = url.slice(0, url.length - end.length);
  return `<a href="${link}" style="color:#1a56db">${link}</a>${end}`;
});

/** Replaces {{first_name}}, {{last_name}}, {{company}} and {{email}}. {{first_name|there}} uses "there" when empty. */
export function personalise(text: string, p: Omit<Person, "id">) {
  const values: Record<string, string> = { first_name: p.firstName, last_name: p.lastName, company: p.company, email: p.email, name: [p.firstName, p.lastName].filter(Boolean).join(" ") };
  return text.replace(/\{\{\s*(\w+)\s*(?:\|([^}]*))?\}\}/g, (all, key: string, fallback?: string) => (key.toLowerCase() in values ? values[key.toLowerCase()] || (fallback ?? "").trim() : all));
}

export function renderEmail(c: Content, p: Person, opts: { postalAddress: string; fromName: string; test?: boolean; preview?: boolean }) {
  const subject = (opts.test ? "[Test] " : "") + personalise(c.subject, p);
  const heading = personalise(c.heading, p);
  const body = personalise(c.body, p);
  const button = personalise(c.buttonText, p);
  const quiet = opts.test || opts.preview;
  const href = c.buttonUrl && (c.trackClicks && !quiet ? clickLink(p.id, c.buttonUrl) : c.buttonUrl);
  const unsubscribe = quiet ? "#unsubscribe-link-in-real-emails" : unsubscribePage(p.id);
  const paragraphs = body.split(/\n{2,}/).map((para) => `<p style="margin:0 0 14px">${linkify(esc(para)).replace(/\n/g, "<br>")}</p>`).join("");

  // Plain, like an email written in Gmail: no banner or card, so it reads as a personal email.
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:0;padding:12px">
<div style="max-width:640px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#202124">
${heading ? `<p style="margin:0 0 14px;font-size:16px"><b>${esc(heading)}</b></p>` : ""}${paragraphs}
${href && button ? `<p style="margin:18px 0"><a href="${esc(href)}" style="color:#1a56db;font-weight:bold">${esc(button)}</a></p>` : ""}
<p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#70757a">${esc(opts.fromName)} · ${esc(opts.postalAddress).replace(/\n/g, ", ")}<br>
Don’t want these emails? <a href="${esc(unsubscribe)}" style="color:#70757a">Unsubscribe</a></p>
</div>
${c.trackOpens && !quiet ? `<img src="${esc(openPixel(p.id))}" width="1" height="1" alt="" style="display:block;border:0">` : ""}
</body></html>`;

  const text = [heading, body, href && button ? `${button}: ${c.buttonUrl}` : "", "--", `${opts.fromName} · ${opts.postalAddress.replace(/\n/g, ", ")}`, `Unsubscribe: ${unsubscribe}`].filter(Boolean).join("\n\n");
  const headers: Record<string, string> = opts.test ? {} : {
    "List-Unsubscribe": `<${unsubscribeOneClick(p.id)}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
  return { subject, html, text, headers };
}
