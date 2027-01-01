// Builds the email a recipient gets: personalised text (and the button older campaigns have), the sender's postal
// address when one is set, and a plain line saying how to stop the emails.
// Opting out is by reply: every email ends with "just reply \"stop\"", and the inbox reader (inbox/index.ts) puts
// anyone who replies stop, unsubscribe or remove me on the workspace's unsubscribe list. That meets CAN-SPAM and
// CASL (a working way to opt out, honoured automatically) and keeps the email looking like one person writing to
// another: no unsubscribe link to a shared domain and no List-Unsubscribe header, which mark an email as bulk.
// Each email ID sends at most a few hundred a day, far below Gmail's bulk-sender threshold for that header.
import { clickLink, openPixel } from "./links.ts";

export type Content = { subject: string; heading: string; body: string; buttonText: string; buttonUrl: string; trackOpens: boolean; trackClicks: boolean };
export type Person = { id: string; email: string; firstName: string; lastName: string; company: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Web addresses written in the message become links, as Gmail does. Not tracked: they go straight to the page. */
const linkify = (escaped: string) => escaped.replace(/\bhttps?:\/\/[^\s<]+/g, (url) => {
  const end = url.match(/(?:[.,:!?)]|&#39;|&#34;)+$/)?.[0] ?? "";
  const link = url.slice(0, url.length - end.length);
  return `<a href="${link}">${link}</a>${end}`;
});

/** Replaces {{first_name}}, {{last_name}}, {{company}} and {{email}}. {{first_name|there}} uses "there" when empty. */
export function personalise(text: string, p: Omit<Person, "id">) {
  const values: Record<string, string> = { first_name: p.firstName, last_name: p.lastName, company: p.company, email: p.email, name: [p.firstName, p.lastName].filter(Boolean).join(" ") };
  return text.replace(/\{\{\s*(\w+)\s*(?:\|([^}]*))?\}\}/g, (all, key: string, fallback?: string) => (key.toLowerCase() in values ? values[key.toLowerCase()] || (fallback ?? "").trim() : all));
}

/** The last line of every campaign email. A reply that asksToStop() puts the person on the unsubscribe list. */
export const OPT_OUT = "If you\u2019d rather not hear from me again, just reply \"stop\".";

/**
 * True when a reply asks to stop the emails: its own words (the quoted email below them left out) are short and
 * say stop, unsubscribe, remove me, opt out, or no thanks / not interested.
 */
export function asksToStop(text: string) {
  const own = text.split(/\r?\n(?:On .{5,200}wrote:|-{2,}\s*Original Message|From: |>)/i)[0].replace(/\s+/g, " ").trim().toLowerCase();
  if (!own || own.split(" ").length > 12) return false;
  return /\b(stop|unsubscribe|remove me|remove my (email|address)|take me off|opt[ -]?out|do not (email|contact)|don't (email|contact)|not interested|no thanks|no thank you)\b/.test(own) || /^(no|nope)[.!]*$/.test(own);
}

export function renderEmail(c: Content, p: Person, opts: { postalAddress: string; fromName: string; test?: boolean; preview?: boolean }) {
  const subject = (opts.test ? "[Test] " : "") + personalise(c.subject, p);
  const heading = personalise(c.heading, p);
  const body = personalise(c.body, p);
  const button = personalise(c.buttonText, p);
  const quiet = opts.test || opts.preview;
  const href = c.buttonUrl && (c.trackClicks && !quiet ? clickLink(p.id, c.buttonUrl) : c.buttonUrl);

  // Written the way Gmail itself writes an email: lines in a <div dir="ltr">, with no page layout, fonts, colours
  // or pictures, so it reads as a personal email. Layout, pictures and tracked links are what make Gmail file mail
  // under Promotions, so the open-tracking picture is only added when the campaign asks for it.
  // The postal address is optional; the line on how to stop the emails is always there.
  const address = opts.postalAddress.trim().replace(/\r?\n/g, ", ");
  const footer = [address && `${opts.fromName} · ${address}`, OPT_OUT].filter(Boolean) as string[];
  // One plain font for the whole email, as Gmail sets when a default text style is chosen: without it, Outlook on a
  // computer shows the email in Times New Roman.
  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif">`,
    heading && `<div dir="ltr"><b>${esc(heading)}</b><br><br></div>`,
    `<div dir="ltr">${linkify(esc(body)).replace(/\r?\n/g, "<br>")}</div>`,
    href && button && `<div dir="ltr"><br><a href="${esc(href)}">${esc(button)}</a></div>`,
    `<div dir="ltr"><br></div>`,
    `<div dir="ltr">${footer.map(esc).join("<br>")}</div>`,
    `</div>`,
    c.trackOpens && !quiet && `<img src="${esc(openPixel(p.id))}" width="1" height="1" alt="">`,
  ].filter(Boolean).join("\n");
  // With no button and no open tracking the email needs nothing HTML can do, so it is sent as plain text only,
  // like an email typed in a simple mail app. That is the most personal-looking email there is.
  const plain = !(href && button) && !(c.trackOpens && !quiet);

  const text = [heading, body, href && button ? `${button}: ${c.buttonUrl}` : "", footer.join("\n")].filter(Boolean).join("\n\n");
  const headers: Record<string, string> = {};
  return { subject, html, text, headers, plain };
}
