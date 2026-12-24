// Works out where an email address is hosted, so connecting an email ID only needs the address and its password.
import { lookup, Resolver, resolveMx } from "node:dns/promises";
import { domainOf, knownProvider, type HostedAt } from "./address.ts";
import type { Security } from "./network.ts";

/** The domain's mail servers. When this machine's resolver doesn't answer (some networks refuse MX queries), a public one is asked. */
async function mailServersOf(domain: string): Promise<string[]> {
  const names = (list: { exchange: string }[]) => list.map((m) => m.exchange.toLowerCase().replace(/\.$/, ""));
  try {
    return names(await resolveMx(domain));
  } catch (e) {
    // No such domain, or no MX records: there's nothing to find.
    if (["ENOTFOUND", "ENODATA"].includes((e as NodeJS.ErrnoException).code ?? "")) return [];
    const publicDns = new Resolver({ timeout: 3000, tries: 1 });
    publicDns.setServers(["1.1.1.1", "8.8.8.8"]);
    return publicDns.resolveMx(domain).then(names, () => []);
  }
}

/**
 * The big providers are known by the address's domain. Company email is found from the domain's MX records:
 * Google Workspace, Microsoft 365, Zoho or Yahoo. Null when it can't be told.
 */
export async function detectProvider(email: string): Promise<HostedAt | null> {
  const domain = domainOf(email);
  if (!domain) return null;
  const known = knownProvider(email);
  if (known) return known;
  const mx = await mailServersOf(domain);
  if (mx.some((h) => /(^|\.)(google\.com|googlemail\.com)$/.test(h))) return "google_workspace";
  if (mx.some((h) => /(^|\.)(outlook\.com|office365\.us)$/.test(h))) return "microsoft";
  if (mx.some((h) => /(^|\.)zoho\.(com|in|eu)$/.test(h))) return "zoho";
  if (mx.some((h) => /(^|\.)yahoodns\.net$/.test(h))) return "yahoo";
  return null;
}

/** For other hosts (cPanel, Hostinger, GoDaddy …): the usual smtp. / imap. / mail. server names, when they exist. */
export async function guessServers(email: string) {
  const domain = domainOf(email);
  if (!domain) return null;
  const first = async (names: string[]) => {
    for (const name of names) if (await lookup(name).then(() => true, () => false)) return name;
    return null;
  };
  const smtpHost = await first([`smtp.${domain}`, `mail.${domain}`]);
  if (!smtpHost) return null;
  const imapHost = await first([`imap.${domain}`, `mail.${domain}`]);
  return {
    smtpHost, smtpPort: 587, smtpSecurity: "starttls" as Security,
    imapHost, imapPort: imapHost ? 993 : null, imapSecurity: imapHost ? ("ssl" as Security) : null,
  };
}
