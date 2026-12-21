// End-to-end tests for "Sign in with Google": a fake Google token server, and test mail servers that only accept
// the access token it hands out (XOAUTH2), so the whole sign-in and sending path is exercised.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { stack } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const hoodiecrow = require("hoodiecrow-imap");

const SMTP = 1035, IMAP = 1490, GOOGLE = 3196;
const EMAIL = "rahul.oauth@gmail.test";
const t = stack({
  name: "mailvanta_test_oauth", port: 3108, smtpPort: SMTP, webPort: 8035,
  env: { GOOGLE_CLIENT_ID: "client-1", GOOGLE_CLIENT_SECRET: "secret-1", OAUTH_GOOGLE_BASE: `http://127.0.0.1:${GOOGLE}`, OAUTH_TEST_MAIL_HOST: "localhost", OAUTH_TEST_SMTP_PORT: String(SMTP), OAUTH_TEST_IMAP_PORT: String(IMAP) },
});
let google, imap;
const challenges = new Map();

before(async () => {
  google = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const p = new URLSearchParams(body);
    const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    if (p.get("client_id") !== "client-1" || p.get("client_secret") !== "secret-1") return send(401, { error: "invalid_client" });
    if (p.get("grant_type") === "authorization_code") {
      // PKCE: the verifier must hash to the challenge sent at the start.
      const expected = challenges.get(p.get("code"));
      if (!expected || createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url") !== expected) return send(400, { error: "invalid_grant" });
      const idToken = ["e30", Buffer.from(JSON.stringify({ email: EMAIL, email_verified: true })).toString("base64url"), "sig"].join(".");
      return send(200, { access_token: "access-1", refresh_token: "refresh-1", expires_in: 3600, id_token: idToken });
    }
    if (p.get("grant_type") === "refresh_token" && p.get("refresh_token") === "refresh-1") return send(200, { access_token: "access-1", expires_in: 3600 });
    send(400, { error: "invalid_grant" });
  });
  await new Promise((r) => google.listen(GOOGLE, "127.0.0.1", r));
  imap = hoodiecrow({ plugins: ["SASL-IR", "XOAUTH2", "SPECIAL-USE"], users: { [EMAIL]: { password: "unused-password", xoauth2: { accessToken: "access-1" } } }, storage: { INBOX: { messages: [] } } });
  await new Promise((r) => imap.listen(IMAP, r));
});
after(async () => { google?.close(); await new Promise((r) => imap?.close(r)); });

const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const clean = (res) => res.text.replace(/<!-- -->/g, "");

/** Starts sign-in, plays the user approving it, and returns the callback response. */
async function signIn(b, { code = "code-ok", tamperState = false } = {}) {
  const start = await b.go("/api/oauth/google/start");
  assert.equal(start.status, 303);
  const to = new URL(start.location);
  assert.equal(to.origin, `http://127.0.0.1:${GOOGLE}`);
  assert.equal(to.searchParams.get("scope"), "openid email https://mail.google.com/");
  assert.equal(to.searchParams.get("access_type"), "offline");
  challenges.set(code, to.searchParams.get("code_challenge"));
  const state = tamperState ? "forged-state" : to.searchParams.get("state");
  return b.go(`/api/oauth/google/callback?code=${code}&state=${state}`);
}

describe("sign in with Google", { concurrency: 1 }, () => {
  test("connects an email ID without a password, and sends with it", async () => {
    const u = await t.loggedIn();
    assert.match(clean(await u.b.go("/accounts/new")), /Sign in with Google/);
    assert.doesNotMatch(clean(await u.b.go("/accounts/new")), /Sign in with Microsoft/, "only configured providers are offered");

    const res = await signIn(u.b);
    assert.equal(res.status, 303);
    assert.match(decodeURIComponent(res.location), /rahul\.oauth@gmail\.test is connected with Google/);
    const [row] = await q("select id, auth_type, provider, password_enc from sending_accounts where email = $1", [EMAIL]);
    assert.equal(row.auth_type, "oauth");
    assert.equal(row.provider, "gmail");
    assert.ok(!row.password_enc.includes("refresh-1"), "the token is stored encrypted");

    const page = clean(await u.b.go(`/accounts/${row.id}`));
    assert.match(page, /Connected by signing in with Google/);
    assert.doesNotMatch(page, /name="password"/);
    const sent = await u.b.submit(`/accounts/${row.id}`, { to: "me@oauth.test" });
    assert.match(clean(sent), /Test email sent to me@oauth\.test/);
    const mail = await t.until(() => t.inbox().messages.find((m) => m.to === "me@oauth.test"), "test email");
    assert.equal(mail.fromAddress, EMAIL);
  });

  test("forged or replayed sign-ins are refused", async () => {
    const u = await t.loggedIn();
    const forged = await signIn(u.b, { code: "code-2", tamperState: true });
    assert.match(decodeURIComponent(forged.location), /didn’t start here/);
    // Another browser can't finish a sign-in this one started.
    const start = await u.b.go("/api/oauth/google/start");
    const state = new URL(start.location).searchParams.get("state");
    const other = await t.loggedIn();
    const res = await other.b.go(`/api/oauth/google/callback?code=code-ok&state=${state}`);
    assert.match(decodeURIComponent(res.location), /didn’t start here/);
    assert.match(decodeURIComponent((await u.b.go("/api/oauth/google/callback?error=access_denied")).location), /Sign-in was cancelled/);
    assert.equal((await new t.Browser().go("/api/oauth/google/start")).location, `${t.BASE}/login`);
  });
});
