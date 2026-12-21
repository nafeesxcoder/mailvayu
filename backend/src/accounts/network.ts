// Customers type in their own mail server names, so the server would connect wherever they point it.
// This check keeps those connections to real mail ports on the public internet, so the form can't be
// used to reach the database, cloud metadata or other machines inside our network.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type Security = "ssl" | "starttls" | "none";

const PORTS = { smtp: [25, 465, 587, 2525], imap: [143, 993] } as const;

function isPrivate(ip: string) {
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb") || v6.startsWith("ff");
}

/** Local servers are allowed in development and tests, where the test inbox runs on this computer. */
const allowLocal = () => process.env.NODE_ENV !== "production" || process.env.ALLOW_LOCAL_MAIL_SERVERS === "true";

/**
 * Resolves the host once and returns the address to connect to, so a DNS answer that changes between
 * the check and the connection can't redirect it. TLS still checks the certificate against the host name.
 */
export async function checkMailServer(host: string, port: number, kind: "smtp" | "imap"): Promise<{ address?: string; error?: string }> {
  const allowed: readonly number[] = PORTS[kind];
  const local = allowLocal();
  if (!allowed.includes(port) && !(local && port > 1024)) return { error: `Port ${port} isn’t used for ${kind.toUpperCase()}. Use ${allowed.join(", ")}.` };
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
    if (!addresses.length) throw new Error("no address");
  } catch {
    return { error: `the server ${host} doesn’t exist. Check the spelling.` };
  }
  if (!local && addresses.some((a) => isPrivate(a.address))) return { error: `${host} isn’t a public mail server.` };
  // IPv4 first: many mail hosts publish IPv6 addresses that don't accept mail.
  const best = addresses.find((x) => isIP(x.address) === 4) ?? addresses[0];
  return { address: best.address };
}
