// Unit tests that need no database or server: password encryption, the mail server address check and working out where an address is hosted.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

process.env.CREDENTIALS_KEY = randomBytes(32).toString("base64");
const { decrypt, encrypt } = await import("../src/secrets.ts");
const { checkMailServer } = await import("../src/accounts/network.ts");
const { detectProvider, guessServers } = await import("../src/accounts/detect.ts");
const { cleanAppPassword, senderName } = await import("../src/accounts/address.ts");

test("connecting needs only an address: the provider, name and App Password are worked out", async () => {
  for (const [email, provider] of [["a@gmail.com", "gmail"], ["a@googlemail.com", "gmail"], ["a@outlook.com", "outlook"], ["a@hotmail.co.uk", "outlook"], ["a@yahoo.co.in", "yahoo"], ["a@yahoo.de", "yahoo"], ["a@zohomail.in", "zoho"]]) {
    assert.equal(await detectProvider(email), provider, email);
  }
  assert.equal(await detectProvider("a@company.invalid"), null, "an unknown domain with no MX records");
  assert.equal(await guessServers("a@company.invalid"), null);
  assert.equal(cleanAppPassword("abcd efgh ijkl mnop"), "abcdefghijklmnop", "Google shows App Passwords in groups of four");
  assert.equal(cleanAppPassword(" ABCD efgh IJKL mnop "), "ABCDefghIJKLmnop");
  assert.equal(cleanAppPassword("my real pass 1"), "my real pass 1", "other passwords keep their spaces");
  assert.equal(senderName("rahul.sharma@acme.com", "Nafees Ahmad"), "Rahul Sharma", "a first and last name in the address");
  assert.equal(senderName("priya_mehta99@gmail.com"), "Priya Mehta");
  assert.equal(senderName("nafees5253@gmail.com", "Nafees Ahmad"), "Nafees Ahmad", "otherwise the owner's name");
  assert.equal(senderName("sales@acme.com", " Nafees Ahmad "), "Nafees Ahmad");
  assert.equal(senderName("sales@acme.com"), "Sales");
  assert.equal(senderName("42@acme.com"), "42@acme.com");
});

test("passwords round-trip and differ every time", () => {
  const a = encrypt("app-pass"), b = encrypt("app-pass");
  assert.notEqual(a, b);
  assert.equal(decrypt(a), "app-pass");
  assert.ok(!a.includes("app-pass"));
});

test("a changed or swapped ciphertext is refused", () => {
  const [v, iv, tag, data] = encrypt("app-pass").split(":");
  const flipped = Buffer.from(data, "base64"); flipped[0] ^= 1;
  assert.throws(() => decrypt([v, iv, tag, flipped.toString("base64")].join(":")));
  const real = process.env.CREDENTIALS_KEY;
  const stored = encrypt("app-pass");
  process.env.CREDENTIALS_KEY = randomBytes(32).toString("base64");
  assert.throws(() => decrypt(stored), "another key can't read it");
  process.env.CREDENTIALS_KEY = real;
});

test("a missing key is a clear error", () => {
  const real = process.env.CREDENTIALS_KEY;
  process.env.CREDENTIALS_KEY = "";
  assert.throws(() => encrypt("x"), /CREDENTIALS_KEY/);
  process.env.CREDENTIALS_KEY = real;
});

test("in production, mail servers must be public and on mail ports", async () => {
  const env = { ...process.env };
  Object.assign(process.env, { NODE_ENV: "production", ALLOW_LOCAL_MAIL_SERVERS: "" });
  try {
    assert.match((await checkMailServer("localhost", 587, "smtp")).error, /isn’t a public mail server/);
    assert.match((await checkMailServer("127.0.0.1", 25, "smtp")).error, /isn’t a public mail server/);
    assert.match((await checkMailServer("169.254.169.254", 465, "smtp")).error, /isn’t a public mail server/);
    assert.match((await checkMailServer("10.1.2.3", 993, "imap")).error, /isn’t a public mail server/);
    assert.match((await checkMailServer("localhost", 5433, "smtp")).error, /Port 5433 isn’t used/);
    assert.match((await checkMailServer("8.8.8.8", 993, "smtp")).error, /Port 993 isn’t used for SMTP/);
    assert.equal((await checkMailServer("8.8.8.8", 587, "smtp")).address, "8.8.8.8");
  } finally {
    process.env = env;
  }
});
