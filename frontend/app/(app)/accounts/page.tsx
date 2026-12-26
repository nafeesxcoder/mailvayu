import type { Metadata } from "next";
import Link from "next/link";
import { accountsWithUsage, planUsage, PRESETS } from "@mailvanta/backend/accounts";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { GmailMark, MicrosoftMark } from "@/components/Providers";
import { Badge, EmptyArt, PageHead, num } from "@/components/ui";
import { statusLabel } from "@/components/accounts/labels";
import { requireUser } from "@/lib/auth/session";
import "./accounts.css";

export const metadata: Metadata = { title: "Email IDs" };

type Account = Awaited<ReturnType<typeof accountsWithUsage>>[number];

const providerNames: Partial<Record<Account["provider"], string>> = {
  google_workspace: "Google Workspace", microsoft: "Microsoft 365", outlook: "Outlook", custom: "SMTP",
};

function ProviderMark({ provider }: Pick<Account, "provider">) {
  switch (provider) {
    case "gmail":
    case "google_workspace": return <GmailMark />;
    case "microsoft":
    case "outlook": return <MicrosoftMark />;
    case "yahoo": return "Y!";
    case "zoho": return "Z";
    default: return <Icon name="account" />;
  }
}

function remaining(account: Account) {
  return Math.max(0, account.todayLimit - account.used);
}

function SenderRow({ account: a }: { account: Account }) {
  const left = remaining(a);
  const warming = a.todayLimit < a.dailyLimit;
  const limit = warming
    ? `Up to ${num(a.todayLimit)} a day during warm-up, then ${num(a.dailyLimit)} a day after two weeks`
    : `Up to ${num(a.todayLimit)} a day`;
  const manage = `/accounts/${a.id}`;
  const domainStart = a.email.lastIndexOf("@") + 1;
  return (
    <li className="sender-row" data-status={a.status}>
      <div className="sender-identity">
        <span className="sender-provider" data-provider={a.provider} aria-hidden="true"><ProviderMark provider={a.provider} /></span>
        <div>
          <h2><Link href={manage}>{a.email.slice(0, domainStart)}<wbr />{a.email.slice(domainStart)}</Link></h2>
          <p>{a.fromName} · {providerNames[a.provider] ?? PRESETS[a.provider].label}</p>
        </div>
      </div>
      <div className="sender-status">
        <Badge>{statusLabel[a.status]}</Badge>
        <span>{a.imapHost ? "Inbox enabled" : "Sending only"}</span>
      </div>
      <div className="sender-limit" title={limit}>
        <div>
          <span><span className="sender-usage-label">Today · </span><b>{num(a.used)}</b> / {num(a.todayLimit)}</span>
          {a.status === "active" && <span>{left ? `${num(left)} left` : "Limit reached"}</span>}
        </div>
        <progress value={Math.min(a.used, a.todayLimit)} max={a.todayLimit}
          aria-label={`Daily limit used by ${a.email}`} aria-valuetext={`${num(a.used)} used today. ${limit}`} />
        {warming && <small><Icon name="clock" size={13} />Warming up to {num(a.dailyLimit)}/day</small>}
      </div>
      <div className="sender-actions">
        <Link className="sender-manage" href={manage} aria-label={`Manage ${a.email}`} title="Manage account">
          <Icon name="settings" size={16} /><span>Manage</span>
        </Link>
        {a.imapHost && <Link className="sender-mailbox" href={`/mail/${a.id}`} aria-label={`Open mailbox for ${a.email}`}>
          <Icon name="mailbox" size={16} />Open mailbox
        </Link>}
      </div>
      {a.status === "error" && <p className="sender-error">{a.lastError || "Check the connection in your account settings."}</p>}
    </li>
  );
}

export default async function Accounts({ searchParams }: PageProps<"/accounts">) {
  const { workspace } = await requireUser();
  const [accounts, usage, { done }] = await Promise.all([accountsWithUsage(workspace.id), planUsage(workspace.id), searchParams]);
  const full = usage.left === 0;
  const active = accounts.filter((a) => a.status === "active");
  const totalDaily = active.reduce((t, a) => t + a.todayLimit, 0);
  const available = active.reduce((t, a) => t + remaining(a), 0);

  return (
    <>
      <PageHead title="Email IDs" text="Connect the email IDs you send from, and check their daily limits and mailbox access."
        action={full ? <span className="fine">Plan limit reached</span> : accounts.length > 0 && <Link className="btn" href="/accounts/new"><Icon name="plus" />Connect email ID</Link>} />
      <Done text={done} />
      <section className="panel sender-summary" aria-label="Plan and sending limits">
        <p><b>{num(usage.used)} of {num(usage.plan.maxAccounts)}</b> email IDs on the {usage.plan.name} plan</p>
        <p><b>{num(totalDaily)}</b> emails a day</p>
        <p><b>{num(available)}</b> remaining today</p>
      </section>
      {full && <p className="notice">You’ve connected every email ID your plan allows. <Link href="/billing">View plans</Link></p>}
      {accounts.length === 0 ? (
        <section className="panel empty">
          <EmptyArt name="inbox" />
          <h2>No email IDs yet</h2>
          <p>Connect Gmail, Google Workspace, Microsoft 365, Zoho or any SMTP email. Each one gets its own daily limit.</p>
          <Link className="btn" href="/accounts/new"><Icon name="plus" />Connect email ID</Link>
        </section>
      ) : (
        <section className="panel flush sender-list" aria-label="Sending accounts">
          <div className="sender-columns" aria-hidden="true">
            <span>Email ID</span><span>Connection</span><span>Today’s usage</span><span>Actions</span>
          </div>
          <ul>{accounts.map((account) => <SenderRow key={account.id} account={account} />)}</ul>
        </section>
      )}
    </>
  );
}
