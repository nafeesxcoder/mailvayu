// "Sign in with Google / Microsoft" for email IDs, using OAuth 2.0 with PKCE. The refresh token is stored
// encrypted like a password; short-lived access tokens are fetched when needed and kept in memory only.
import { createHash, randomBytes } from "node:crypto";

export type OAuthProvider = "google" | "microsoft";

const DEFAULTS = {
  google: { auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", scope: "openid email https://mail.google.com/" },
  microsoft: { auth: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token", scope: "openid email offline_access https://outlook.office.com/SMTP.Send https://outlook.office.com/IMAP.AccessAsUser.All" },
} as const;

/** OAUTH_GOOGLE_BASE / OAUTH_MICROSOFT_BASE point both endpoints at a test server. */
function endpoints(p: OAuthProvider) {
  const base = process.env[p === "google" ? "OAUTH_GOOGLE_BASE" : "OAUTH_MICROSOFT_BASE"];
  return base ? { ...DEFAULTS[p], auth: `${base}/authorize`, token: `${base}/token` } : DEFAULTS[p];
}
function client(p: OAuthProvider) {
  const prefix = p === "google" ? "GOOGLE" : "MICROSOFT";
  return { id: process.env[`${prefix}_CLIENT_ID`] ?? "", secret: process.env[`${prefix}_CLIENT_SECRET`] ?? "" };
}
export const oauthConfigured = (p: OAuthProvider) => Boolean(client(p).id && client(p).secret);

export function redirectUri(p: OAuthProvider) {
  return new URL(`/api/oauth/${p}/callback`, process.env.APP_URL).href;
}

/** A new login attempt: the state ties the callback to this browser, the verifier proves it's the same app. */
export function begin(p: OAuthProvider, loginHint?: string) {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL(endpoints(p).auth);
  url.search = new URLSearchParams({
    client_id: client(p).id, redirect_uri: redirectUri(p), response_type: "code", scope: endpoints(p).scope, state,
    code_challenge: challenge, code_challenge_method: "S256",
    ...(p === "google" ? { access_type: "offline", prompt: "consent" } : { prompt: "select_account" }),
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return { url: url.href, state, verifier };
}

async function tokenRequest(p: OAuthProvider, params: Record<string, string>) {
  const res = await fetch(endpoints(p).token, {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client(p).id, client_secret: client(p).secret, ...params }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) throw Object.assign(new Error(data.error_description ?? data.error ?? "Sign-in failed"), { code: "EAUTH" });
  return data;
}

/** The email in an ID token. It came straight from the provider over TLS, so its signature needn't be checked here (OIDC 3.1.3.7). */
function emailFrom(idToken?: string) {
  if (!idToken) return null;
  try {
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8")) as { email?: string; preferred_username?: string; email_verified?: boolean };
    const email = (claims.email ?? claims.preferred_username ?? "").toLowerCase();
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
  } catch {
    return null;
  }
}

export async function finish(p: OAuthProvider, code: string, verifier: string) {
  const t = await tokenRequest(p, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri(p) });
  const email = emailFrom(t.id_token);
  if (!t.refresh_token) throw Object.assign(new Error("The provider didn’t allow offline access. Try again and accept every permission."), { code: "EAUTH" });
  if (!email) throw Object.assign(new Error("The provider didn’t share the email address."), { code: "EAUTH" });
  remember(t.refresh_token, t.access_token!, t.expires_in);
  return { email, refreshToken: t.refresh_token };
}

const cache = new Map<string, { token: string; until: number }>();
const keyOf = (refreshToken: string) => createHash("sha256").update(refreshToken).digest("hex");
function remember(refreshToken: string, token: string, expiresIn = 3600) {
  cache.set(keyOf(refreshToken), { token, until: Date.now() + (expiresIn - 120) * 1000 });
}

/** A current access token for a stored refresh token, refreshed when it's about to expire. */
export async function accessToken(p: OAuthProvider, refreshToken: string) {
  const hit = cache.get(keyOf(refreshToken));
  if (hit && hit.until > Date.now()) return hit.token;
  const t = await tokenRequest(p, { grant_type: "refresh_token", refresh_token: refreshToken });
  remember(refreshToken, t.access_token!, t.expires_in);
  return t.access_token!;
}
