// What can be told from an email address alone. No server code, so the connect form in the browser uses it too.

export type HostedAt = "gmail" | "outlook" | "yahoo" | "google_workspace" | "microsoft" | "zoho" | "custom";

const BY_DOMAIN: Record<string, HostedAt> = {
  "gmail.com": "gmail", "googlemail.com": "gmail",
  "outlook.com": "outlook", "outlook.in": "outlook", "hotmail.com": "outlook", "hotmail.co.uk": "outlook", "live.com": "outlook", "live.in": "outlook", "msn.com": "outlook",
  "yahoo.com": "yahoo", "yahoo.co.in": "yahoo", "yahoo.in": "yahoo", "yahoo.co.uk": "yahoo", "ymail.com": "yahoo", "rocketmail.com": "yahoo",
  "zoho.com": "zoho", "zohomail.com": "zoho", "zohomail.in": "zoho",
};

export const domainOf = (email: string) => email.split("@")[1]?.trim().toLowerCase() ?? "";

/** The big free providers, known by the address's domain. Company domains need a DNS lookup (detect.ts). */
export function knownProvider(email: string): HostedAt | null {
  const domain = domainOf(email);
  if (BY_DOMAIN[domain]) return BY_DOMAIN[domain];
  if (/^(yahoo|ymail)\./.test(domain)) return "yahoo";
  if (/^(hotmail|outlook|live)\./.test(domain)) return "outlook";
  return null;
}

/** Google, Yahoo and Microsoft show App Passwords in groups of four ("abcd efgh ijkl mnop"); the spaces aren't part of it. */
export const cleanAppPassword = (password: string) => (/^\s*[a-z]{4}( [a-z]{4}){3}\s*$/i.test(password) ? password.replace(/\s+/g, "") : password);

/**
 * The sender name when none is given. An address made of a first and last name ("rahul.sharma@…") gives
 * "Rahul Sharma"; any other ("nafees5253@…", "sales@…") uses the account owner's name, when there is one.
 */
export function senderName(email: string, ownerName?: string | null) {
  const words = (email.split("@")[0] ?? "").replace(/\d+/g, " ").split(/[._\-+ ]+/).filter(Boolean);
  const fromAddress = words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ");
  const owner = ownerName?.trim();
  return (words.length >= 2 || !owner ? fromAddress || email.trim() : owner).slice(0, 80);
}
