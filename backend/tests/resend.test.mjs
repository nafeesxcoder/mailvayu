// Account emails through Resend, checked against a fake Resend API on localhost (nothing reaches resend.com).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

const seen = [];
let reply = { status: 200, body: { id: "email_1" } };
const api = createServer((req, res) => {
  let data = "";
  req.on("data", (c) => (data += c));
  req.on("end", () => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: JSON.parse(data) });
    res.writeHead(reply.status, { "Content-Type": "application/json" }).end(JSON.stringify(reply.body));
  });
});
await new Promise((r) => api.listen(0, "127.0.0.1", r));
Object.assign(process.env, { RESEND_API_URL: `http://127.0.0.1:${api.address().port}`, RESEND_API_KEY: "re_test", MAIL_FROM: "MailVayu <no-reply@example.com>", SMTP_HOST: "", APP_URL: "http://localhost:3000" });
const { sendAccountMail } = await import("../src/mail.ts");
const mail = { to: "new@example.com", subject: "Confirm your email", text: "Hi", button: "Confirm", url: "http://localhost:3000/verify?t=1", after: "Ignore if not you." };

test.after(() => api.close());

test("with real email off, Resend gets nothing and the SMTP test inbox is used", async () => {
  process.env.ALLOW_REAL_EMAIL = "false";
  await assert.rejects(sendAccountMail(mail), /SMTP_HOST is not set/);
  assert.equal(seen.length, 0);
});

test("account emails go to Resend with the key, sender and link", async () => {
  process.env.ALLOW_REAL_EMAIL = "true";
  await sendAccountMail(mail);
  const [call] = seen;
  assert.equal(call.method, "POST");
  assert.equal(call.url, "/emails");
  assert.equal(call.auth, "Bearer re_test");
  assert.equal(call.body.from, "MailVayu <no-reply@example.com>");
  assert.deepEqual(call.body.to, ["new@example.com"]);
  assert.equal(call.body.subject, "Confirm your email");
  assert.ok(call.body.text.includes(mail.url) && call.body.html.includes(mail.url));
  assert.ok(call.body.html.includes('src="http://localhost:3000/brand/logo-email.png" alt="MailVayu"'));
  assert.ok(call.body.text.endsWith("MailVayu"));
});

test("a Resend error is reported with its message", async () => {
  reply = { status: 403, body: { statusCode: 403, message: "The example.com domain is not verified." } };
  await assert.rejects(sendAccountMail(mail), /403.*not verified/);
});
