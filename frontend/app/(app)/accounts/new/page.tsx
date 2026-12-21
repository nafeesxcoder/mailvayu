import type { Metadata } from "next";
import Link from "next/link";
import { planUsage, PRESETS } from "@mailvanta/backend/accounts";
import { AccountForm } from "@/components/accounts/AccountForm";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Connect email ID" };

export default async function NewAccount() {
  const { workspace } = await requireUser();
  const usage = await planUsage(workspace.id);
  return (
    <div className="narrow">
      <header className="page-head"><div><Link className="link back" href="/accounts"><Icon name="back" size={16} />Email accounts</Link><h1>Connect email ID</h1>
        <p>MailVanta checks the login before saving. Nothing is sent.</p></div></header>
      {usage.left === 0
        ? <section className="panel empty"><h2>Plan limit reached</h2><p>The {usage.plan.name} plan allows {usage.plan.maxAccounts} email IDs. Upgrade your plan to connect more.</p><Link className="btn outline" href="/accounts">Back to email accounts</Link></section>
        : <AccountForm presets={PRESETS} dailyCap={usage.plan.maxDailyPerAccount} />}
    </div>
  );
}
