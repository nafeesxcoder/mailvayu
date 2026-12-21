// A local test inbox. It accepts mail over SMTP, shows it in the browser and never passes it on.
import { createServer } from "node:http";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";

/** A header exactly as sent, without mailparser's interpretation. */
const line = (m, key) => m.headerLines.find((h) => h.key === key)?.line.replace(/^[^:]+:\s*/, "");
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const listen = (server, port) => new Promise((ok, no) => { server.on("error", no); server.listen(port, "127.0.0.1", ok); });

export async function startInbox({ smtpPort, webPort }) {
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
        messages.unshift({ fromHeader: m.from?.value?.[0]?.name, fromAddress: m.from?.value?.[0]?.address, messageId: m.messageId, inReplyTo: m.inReplyTo, references: m.references, listUnsubscribe: line(m, "list-unsubscribe"), listUnsubscribePost: line(m, "list-unsubscribe-post"), to: session.envelope.rcptTo.map((r) => r.address).join(", "), from: m.from?.text, subject: m.subject, text: m.text, html: m.html || "", date: new Date().toISOString() });
        messages.length = Math.min(messages.length, 200);
        done();
      }, done);
    },
  });
  smtp.on("error", () => {}); // a client hanging up must not stop the inbox

  const web = createServer((req, res) => {
    if (req.url === "/messages.json") return res.setHeader("Content-Type", "application/json").end(JSON.stringify(messages));
    // Mail is shown in sandboxed frames, so scripts inside it can't run.
    const list = messages.map((m, i) => `<details ${i ? "" : "open"}><summary><b>${esc(m.subject)}</b> to ${esc(m.to)} <small>${esc(new Date(m.date).toLocaleTimeString())}</small></summary><iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${esc(`<base target="_blank">${m.html || `<pre>${esc(m.text)}</pre>`}`)}"></iframe></details>`).join("");
    res.setHeader("Content-Type", "text/html; charset=utf-8").end(`<!doctype html><title>MailVanta test inbox</title><style>body{font:16px system-ui;max-width:760px;margin:40px auto;padding:0 20px;color:#0f172a}details{border:1px solid #e2e8f0;border-radius:10px;margin:12px 0;padding:14px}summary{cursor:pointer}iframe{width:100%;height:420px;border:0;margin-top:12px}</style><h1>Test inbox</h1><p>Newest first. Nothing here was sent to a real person. Refresh to see new mail; it clears when services stop.</p>${list || "<p>No mail yet.</p>"}`);
  });
  await listen(smtp, smtpPort);
  await listen(web, webPort);
  return { messages, stop: () => Promise.all([new Promise((r) => smtp.close(r)), new Promise((r) => { web.close(r); web.closeAllConnections(); })]) };
}
