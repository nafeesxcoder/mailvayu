import type { Metadata } from "next";
import Link from "next/link";
import { accountsWithUsage, planUsage, PRESETS } from "@mailvanta/backend/accounts";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { Badge, EmptyArt, PageHead } from "@/components/ui";
import { statusLabel } from "@/components/accounts/labels";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Email IDs" };

export default async function Accounts({ searchParams }: PageProps<"/accounts">) {
  const { workspace } = await requireUser();
  const [accounts, usage, { done }] = await Promise.all([accountsWithUsage(workspace.id), planUsage(workspace.id), searchParams]);
  const full = usage.left === 0;
  const totalDaily = accounts.filter((a) => a.status === "active").reduce((t, a) => t + a.todayLimit, 0);

  return (
    <>
      <PageHead title="Email IDs" text="Connect the email IDs you send from, and check their daily limits and mailbox access."
        action={full ? <span className="fine">Plan limit reached</span> : accounts.length > 0 && <Link className="btn" href="/accounts/new"><Icon name="plus" />Connect email ID</Link>} />
      <Done text={done} />
      <section className="panel usage">
        <div>
          <p><b>{usage.used} of {usage.plan.maxAccounts}</b> email IDs on the {usage.plan.name} plan</p>
          <progress value={usage.used} max={usage.plan.maxAccounts} aria-label="Email IDs used" />
        </div>
        <div><p><b>{totalDaily.toLocaleString("en-US")}</b> emails a day</p><p className="fine">from connected IDs</p></div>
        {full && <p className="notice">You’ve connected every email ID your plan allows. Upgrade your plan to add more.</p>}
      </section>
      {accounts.length === 0 ? (
        <section className="panel empty">
          <EmptyArt name="inbox" />
          <h2>No email IDs yet</h2>
          <p>Connect Gmail, Google Workspace, Microsoft 365, Zoho or any SMTP email. Each one gets its own daily limit.</p>
          <Link className="btn" href="/accounts/new"><Icon name="plus" />Connect email ID</Link>
        </section>
      ) : (
        <div className="accounts">
          {accounts.map((a) => (
            <section className="panel" key={a.id}>
              <div className="between"><h2><Icon name="account" size={20} /> <Link className="row-link" href={`/accounts/${a.id}`}>{a.email}</Link></h2><Badge>{statusLabel[a.status]}</Badge></div>
              <p>{a.fromName} · {PRESETS[a.provider].label}</p>
              <div className="account-limit">
                <div className="between"><span>Today’s usage</span><b>{a.used.toLocaleString("en-US")} / {a.todayLimit.toLocaleString("en-US")}</b></div>
                <progress value={Math.min(a.used, a.todayLimit)} max={a.todayLimit} aria-label={`Daily limit used by ${a.email}`} />
              </div>
              <p className="fine">{a.status === "error" ? a.lastError : `${a.todayLimit < a.dailyLimit ? `Warming up: ${a.todayLimit.toLocaleString("en-US")} a day now, ${a.dailyLimit.toLocaleString("en-US")} after two weeks` : `Up to ${a.dailyLimit.toLocaleString("en-US")} a day`}${a.imapHost ? " · replies on" : " · sending only"}`}</p>
              <div className="row"><Link className="link" href={`/accounts/${a.id}`}>Manage <Icon name="arrow" size={16} /></Link>{a.imapHost && <Link className="link" href={`/mail/${a.id}`}><Icon name="mailbox" size={16} />Open mailbox</Link>}</div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
