// A local test inbox. It accepts mail over SMTP, shows it in the browser and never passes it on.
import { createServer } from "node:http";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";

/** A header exactly as sent, without mailparser's interpretation. */
const line = (m, key) => m.headerLines.find((h) => h.key === key)?.line.replace(/^[^:]+:\s*/, "");
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const listen = (server, port) => new Promise((ok, no) => { server.on("error", no); server.listen(port, "127.0.0.1", ok); });

/**
 * With `reply` set ({ port, user, pass } of a local IMAP mailbox), each email gets a "Reply as" form that writes
 * a reply from its recipient into that mailbox, so replies can be tried end to end on one computer.
 */
export async function startInbox({ smtpPort, webPort, reply }) {
  const messages = [];
  const smtp = new SMTPServer({
    // Any login works except the password "wrong-password", so tests can check both outcomes.
    authOptional: true, allowInsecureAuth: true, authMethods: ["PLAIN", "LOGIN", "XOAUTH2"], disabledCommands: ["STARTTLS"], logger: false,
    onAuth: (auth, _session, done) => {
      if (auth.method === "XOAUTH2") return /^access-/.test(auth.accessToken ?? "") ? done(null, { user: auth.username }) : done(null, { data: { status: "401" } });
      return auth.password === "wrong-password" ? done(new Error("Invalid username or password")) : done(null, { user: auth.username || "local" });
    },
    // Addresses starting "bounce" are refused for good and "tempfail" for now, so tests can check both.
    onRcptTo(address, _session, done) {
      if (/^bounce/i.test(address.address)) return done(Object.assign(new Error("No such user"), { responseCode: 550 }));
      if (/^tempfail/i.test(address.address)) return done(Object.assign(new Error("Try again later"), { responseCode: 451 }));
      done();
    },
    onData(stream, session, done) {
      simpleParser(stream).then((m) => {
        messages.unshift({ fromHeader: m.from?.value?.[0]?.name, fromAddress: m.from?.value?.[0]?.address, messageId: m.messageId, inReplyTo: m.inReplyTo, references: m.references, listUnsubscribe: line(m, "list-unsubscribe"), listUnsubscribePost: line(m, "list-unsubscribe-post"), to: session.envelope.rcptTo.map((r) => r.address).join(", "), from: m.from?.text, subject: m.subject, text: m.text, html: m.html || "", attachments: (m.attachments ?? []).map((a) => ({ filename: a.filename, contentType: a.contentType, size: a.size })), date: new Date().toISOString() });
        messages.length = Math.min(messages.length, 200);
        done();
      }, done);
    },
  });
  smtp.on("error", () => {}); // a client hanging up must not stop the inbox

  const web = createServer(async (req, res) => {
    if (reply && req.method === "POST" && req.url === "/reply") {
      let body = ""; for await (const c of req) { body += c; if (body.length > 20000) return res.writeHead(413).end(); }
      const form = new URLSearchParams(body);
      const m = messages[Number(form.get("i"))];
      if (!m) return res.writeHead(404).end("No such email");
      const text = (form.get("text") || "Thanks, I'm interested. Tell me more.").slice(0, 5000);
      const raw = [
        `From: ${m.to}`, `To: ${m.fromAddress}`, `Subject: ${/^re:/i.test(m.subject ?? "") ? m.subject : `Re: ${m.subject ?? ""}`}`,
        `Message-ID: <reply-${Date.now()}@test.local>`, `Date: ${new Date().toUTCString()}`,
        ...(m.messageId ? [`In-Reply-To: ${m.messageId}`, `References: ${m.messageId}`] : []), "", text,
      ].join("\r\n");
      const { ImapFlow } = await import("imapflow");
      const client = new ImapFlow({ host: "127.0.0.1", port: reply.port, secure: false, auth: { user: reply.user, pass: reply.pass }, logger: false });
      client.on("error", () => {});
      try { await client.connect(); await client.append("INBOX", raw); await client.logout(); } catch { return res.writeHead(500).end("Couldn't reach the test mailbox"); }
      res.writeHead(303, { Location: "/?replied=1" }); return res.end();
    }
    if (req.url === "/messages.json") return res.setHeader("Content-Type", "application/json").end(JSON.stringify(messages));
    // Mail is shown in sandboxed frames, so scripts inside it can't run.
    const list = messages.map((m, i) => `<details ${i ? "" : "open"}><summary><b>${esc(m.subject)}</b> to ${esc(m.to)} <small>${esc(new Date(m.date).toLocaleTimeString())}</small></summary><iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${esc(`<base target="_blank">${m.html || `<pre>${esc(m.text)}</pre>`}`)}"></iframe>${reply ? `<form method="post" action="/reply" class="reply"><input type="hidden" name="i" value="${i}"><textarea name="text" rows="2" placeholder="Thanks, I'm interested. Tell me more."></textarea><button>Reply as ${esc(m.to)}</button></form>` : ""}</details>`).join("");
    res.setHeader("Content-Type", "text/html; charset=utf-8").end(`<!doctype html><title>MailVayu test inbox</title><style>body{font:16px system-ui;max-width:760px;margin:40px auto;padding:0 20px;color:#0f172a}details{border:1px solid #e2e8f0;border-radius:10px;margin:12px 0;padding:14px}summary{cursor:pointer}iframe{width:100%;height:420px;border:0;margin-top:12px}.reply{display:flex;gap:8px;margin-top:8px}.reply textarea{flex:1;font:inherit;padding:6px}.reply button{font:inherit;padding:6px 12px;cursor:pointer}</style><h1>Test inbox</h1><p>Newest first. Nothing here was sent to a real person. Refresh to see new mail; it clears when services stop.</p>${list || "<p>No mail yet.</p>"}`);
  });
  await listen(smtp, smtpPort);
  await listen(web, webPort);
  return { messages, stop: () => Promise.all([new Promise((r) => smtp.close(r)), new Promise((r) => { web.close(r); web.closeAllConnections(); })]) };
}
