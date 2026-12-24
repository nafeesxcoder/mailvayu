import { HeroStamp } from "@/components/HeroStamp";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAccount, planUsage, PRESETS } from "@mailvanta/backend/accounts";
import { statusLabel } from "@/components/accounts/labels";
import { AccountForm, RecheckButton, TestEmailForm } from "@/components/accounts/AccountForm";
import { ConfirmButton } from "@/components/contacts/forms";
import { formatDate } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { Badge } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { pauseAccount, removeAccount } from "@/lib/accounts/actions";

export const metadata: Metadata = { title: "Email ID" };

export default async function EditAccount({ params }: PageProps<"/accounts/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const [account, usage] = await Promise.all([getAccount(user.workspace.id, id), planUsage(user.workspace.id)]);
  if (!account) notFound();
  const paused = account.status === "paused";
  return (
    <div className="narrow">
      <header className="page-head"><div><HeroStamp art="contact" /><Link className="link back" href="/accounts"><Icon name="back" size={16} />Email accounts</Link><h1>{account.email}</h1>
        <p><Badge>{statusLabel[account.status]}</Badge> {account.checkedAt && <span className="fine">Last checked {formatDate(account.checkedAt)}</span>}</p></div></header>
      {account.status === "error" && <p className="notice bad">{account.lastError}</p>}
      {paused && <p className="notice">This email ID is paused. Campaigns won’t send from it until you resume it.</p>}

      <section className="panel tools">
        <h2>Check and test</h2>
        <RecheckButton id={account.id} />
        <TestEmailForm id={account.id} defaultTo={user.email} />
      </section>

      <h2 className="section-title">Settings</h2>
      <AccountForm presets={PRESETS} account={account} dailyCap={usage.plan.maxDailyPerAccount} defaultName={user.name} />

      <section className="panel danger-zone">
        <h2>Pause or remove</h2>
        <div className="row">
          <form action={pauseAccount}><input type="hidden" name="id" value={account.id} /><input type="hidden" name="paused" value={paused ? "false" : "true"} /><button className="btn outline">{paused ? "Resume sending" : "Pause sending"}</button></form>
          <form action={removeAccount}><input type="hidden" name="id" value={account.id} /><ConfirmButton message={`Remove ${account.email}? Its saved password is deleted.`}>Remove email ID</ConfirmButton></form>
        </div>
      </section>
    </div>
  );
}
