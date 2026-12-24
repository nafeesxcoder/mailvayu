import { HeroStamp } from "@/components/HeroStamp";
import type { Metadata } from "next";
import Link from "next/link";
import { planUsage, PRESETS } from "@mailvanta/backend/accounts";
import { oauthConfigured } from "@mailvanta/backend/oauth";
import { AccountForm } from "@/components/accounts/AccountForm";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Connect email ID" };

export default async function NewAccount({ searchParams }: PageProps<"/accounts/new">) {
  const { workspace, name } = await requireUser();
  const [usage, sp] = await Promise.all([planUsage(workspace.id), searchParams]);
  const google = oauthConfigured("google"), microsoft = oauthConfigured("microsoft");
  return (
    <div className="narrow">
      <header className="page-head"><div><HeroStamp art="contact" /><Link className="link back" href="/accounts"><Icon name="back" size={16} />Email accounts</Link><h1>Connect email ID</h1>
        <p>Just the email address and its password. MailVayu finds the rest and checks the login before saving. Nothing is sent.</p></div></header>
      {usage.left === 0
        ? <section className="panel empty"><h2>Plan limit reached</h2><p>The {usage.plan.name} plan allows {usage.plan.maxAccounts} email IDs. Upgrade your plan to connect more.</p><Link className="btn outline" href="/accounts">Back to email accounts</Link></section>
        : <>
          {typeof sp.error === "string" && <p className="notice bad" role="alert">{sp.error.slice(0, 300)}</p>}
          {(google || microsoft) && <section className="panel oauth">
            <h2>Sign in instead of a password</h2>
            <p className="fine">Quickest and safest for Gmail, Google Workspace and Microsoft 365. MailVayu gets permission to send and read mail for that address only, and you can remove it any time from your Google or Microsoft account.</p>
            <div className="row">
              {google && <a className="btn outline" href="/api/oauth/google/start">Sign in with Google</a>}
              {microsoft && <a className="btn outline" href="/api/oauth/microsoft/start">Sign in with Microsoft</a>}
            </div>
          </section>}
          <AccountForm presets={PRESETS} dailyCap={usage.plan.maxDailyPerAccount} defaultName={name} />
        </>}
    </div>
  );
}
