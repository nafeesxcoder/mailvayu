import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAccount, planUsage, PRESETS } from "@mailvanta/backend/accounts";
import { statusLabel } from "@/components/accounts/labels";
import { AccountForm, RecheckButton, TestEmailForm } from "@/components/accounts/AccountForm";
import { ConfirmButton } from "@/components/contacts/forms";
import { formatDate } from "@/components/contacts/ContactsNav";
import { Badge, PageHead } from "@/components/ui";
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
    <>
      <PageHead back={{ href: "/accounts", label: "Email accounts" }} title={account.email}
        text={<><Badge>{statusLabel[account.status]}</Badge> {account.checkedAt && <span className="fine">Last checked {formatDate(account.checkedAt)}</span>}</>} />
      {account.status === "error" && <p className="notice bad">{account.lastError}</p>}
      {paused && <p className="notice">This email ID is paused. Campaigns won’t send from it until you resume it.</p>}

      <div className="cols account-editor">
        <AccountForm presets={PRESETS} account={account} dailyCap={usage.plan.maxDailyPerAccount} defaultName={user.name} />
        <aside>
          <section className="panel tools">
            <h2>Test connection</h2>
            <RecheckButton id={account.id} />
            <TestEmailForm id={account.id} defaultTo={user.email} />
          </section>
          <section className="panel danger-zone">
            <h2>Pause or remove</h2>
            <div className="row">
              <form action={pauseAccount}><input type="hidden" name="id" value={account.id} /><input type="hidden" name="paused" value={paused ? "false" : "true"} /><button className="btn outline">{paused ? "Resume sending" : "Pause sending"}</button></form>
              <form action={removeAccount}><input type="hidden" name="id" value={account.id} /><ConfirmButton message={`Remove ${account.email}? Its saved password is deleted.`}>Remove email ID</ConfirmButton></form>
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}
