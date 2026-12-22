// Builds the email a recipient gets: personalised text, the button, the sender's postal address and an
// unsubscribe link in every message, plus the headers mail apps use for one-click unsubscribe.
import { clickLink, openPixel, unsubscribeOneClick, unsubscribePage } from "./links.ts";

export type Content = { subject: string; heading: string; body: string; buttonText: string; buttonUrl: string; trackOpens: boolean; trackClicks: boolean };
export type Person = { id: string; email: string; firstName: string; lastName: string; company: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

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
  const paragraphs = body.split(/\n{2,}/).map((para) => `<p style="margin:0 0 16px;line-height:1.6">${esc(para).replace(/\n/g, "<br>")}</p>`).join("");

  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px 12px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:32px">
${heading ? `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${esc(heading)}</h1>` : ""}${paragraphs}
${href && button ? `<p style="margin:24px 0"><a href="${esc(href)}" style="display:inline-block;background:#2563eb;color:#ffffff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${esc(button)}</a></p>` : ""}
</div>
<p style="max-width:560px;margin:16px auto 0;font-size:12px;line-height:1.6;color:#64748b;text-align:center">${esc(opts.fromName)} · ${esc(opts.postalAddress).replace(/\n/g, ", ")}<br>
Don’t want these emails? <a href="${esc(unsubscribe)}" style="color:#64748b">Unsubscribe</a></p>
${c.trackOpens && !quiet ? `<img src="${esc(openPixel(p.id))}" width="1" height="1" alt="" style="display:block;border:0">` : ""}
</body></html>`;

  const text = [heading, body, href && button ? `${button}: ${c.buttonUrl}` : "", "--", `${opts.fromName} · ${opts.postalAddress.replace(/\n/g, ", ")}`, `Unsubscribe: ${unsubscribe}`].filter(Boolean).join("\n\n");
  const headers: Record<string, string> = opts.test ? {} : {
    "List-Unsubscribe": `<${unsubscribeOneClick(p.id)}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
  return { subject, html, text, headers };
}
