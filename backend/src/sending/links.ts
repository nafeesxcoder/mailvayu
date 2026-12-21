// Signed links in campaign emails: unsubscribe, open pixel and click tracking.
// A recipient id alone could be guessed or swapped; the HMAC makes each link work only as issued.
import { createHmac, timingSafeEqual } from "node:crypto";

function secret() {
  const s = process.env.TRACKING_SECRET ?? "";
  if (s.length < 32) throw new Error("TRACKING_SECRET must be at least 32 characters. See backend/.env.example.");
  return s;
}
const sign = (value: string) => createHmac("sha256", secret()).update(value).digest("base64url").slice(0, 22);
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const recipientToken = (recipientId: string) => `${recipientId}.${sign(`r:${recipientId}`)}`;

/** The recipient id inside a valid token, or null. */
export function readToken(token: string) {
  const [id, mac] = token.split(".");
  if (!id || !mac || !/^[0-9a-f-]{36}$/.test(id)) return null;
  return same(mac, sign(`r:${id}`)) ? id : null;
}

const base = () => {
  if (!process.env.APP_URL) throw new Error("APP_URL is not set");
  return process.env.APP_URL.replace(/\/$/, "");
};

export const unsubscribePage = (recipientId: string) => `${base()}/u/${recipientToken(recipientId)}`;
/** The address mail apps POST to for one-click unsubscribe (RFC 8058). */
export const unsubscribeOneClick = (recipientId: string) => `${base()}/api/unsubscribe/${recipientToken(recipientId)}`;
export const openPixel = (recipientId: string) => `${base()}/api/t/o/${recipientToken(recipientId)}`;

export function clickLink(recipientId: string, url: string) {
  const token = recipientToken(recipientId);
  return `${base()}/api/t/c/${token}?u=${encodeURIComponent(url)}&s=${sign(`c:${token}:${url}`)}`;
}

/** Only redirects to the exact link that was signed, so the tracker can't be used to send people elsewhere. */
export function checkClick(token: string, url: string, mac: string) {
  return same(mac, sign(`c:${token}:${url}`)) && /^https?:\/\//i.test(url);
}
