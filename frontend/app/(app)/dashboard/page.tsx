import type { Metadata } from "next";
import Link from "next/link";
import { accountsWithUsage } from "@mailvanta/backend/accounts";
import { listCampaigns } from "@mailvanta/backend/campaigns";
import { dashboard } from "@mailvanta/backend/reports";
import { statusLabel } from "@/components/accounts/labels";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { SendsChart } from "@/components/SendsChart";
import { Badge, CampaignTable, num } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { toRow } from "@/lib/campaigns/format";
import "./dashboard.css";

export const metadata: Metadata = { title: "Dashboard" };

type Accounts = Awaited<ReturnType<typeof accountsWithUsage>>;

type SetupProps = {
  accounts: Accounts;
  address: boolean;
  audience: boolean;
  manager: boolean;
};

function Setup({ accounts, address, audience, manager }: SetupProps) {
  const connected = accounts.some((a) => a.status === "active");
  const steps = [
    { done: connected, label: connected ? "Email connected" : accounts.length ? "Review email accounts" : "Connect an email", href: accounts.length ? "/accounts" : "/accounts/new" },
    { done: audience, label: audience ? "Contact list ready" : "Add contacts", href: audience ? "/contacts/lists" : "/contacts" },
    { done: address, label: address ? "Address added" : manager ? "Add postal address" : "Ask an admin to add an address", href: !manager && !address ? "/team" : "/settings" },
  ];
  const completed = steps.filter((s) => s.done).length;

  return (
    <div className="campaign-setup">
      <div>
        <span className="setup-ring" aria-hidden="true" style={{ background: `conic-gradient(var(--blue) ${completed / steps.length}turn, #dbe6fc 0)` }}><Icon name="campaign" size={18} /></span>
        <div><h2>Campaign setup</h2><p>{completed} of {steps.length} complete</p></div>
      </div>
      <ol>{steps.map(({ done, label, href }, i) => (
        <li key={href}>
          <Link href={href} data-done={done}>
            <span>{done ? <Icon name="check" size={14} /> : i + 1}</span>
            {label}
            {!done && <Icon name="next" size={15} />}
          </Link>
        </li>
      ))}</ol>
    </div>
  );
}

function AccountList({ accounts }: { accounts: Accounts }) {
  const priority = { error: 0, paused: 1, active: 2 };
  const shown = accounts.toSorted((a, b) => priority[a.status] - priority[b.status]).slice(0, 3);
  return (
    <>
      <div className="panel-heading">
        <h2>Email accounts <span>{num(accounts.length)}</span></h2>
      </div>
      <ul className="account-summary">
        {shown.map((account) => (
          <li key={account.id}>
            <Link href={`/accounts/${account.id}`} title={account.email}>
              <span className="account-initial" aria-hidden="true">{account.email[0].toUpperCase()}</span>
              <span className="account-address">{account.email}</span>
              <Badge>{statusLabel[account.status]}</Badge>
            </Link>
          </li>
        ))}
      </ul>
      <Link className="accounts-action" href="/accounts">
        {accounts.length > shown.length ? `View all ${num(accounts.length)} accounts` : "Manage accounts"}<Icon name="arrow" size={16} />
      </Link>
    </>
  );
}

function SendingAccounts(props: SetupProps) {
  const active = props.accounts.filter((a) => a.status === "active");
  const limit = active.reduce((sum, a) => sum + a.todayLimit, 0);
  const used = active.reduce((sum, a) => sum + a.used, 0);
  const ready = active.length > 0 && props.address && props.audience;
  return (
    <section className="panel daily-accounts">
      <div className="daily-limit">
        <h2>Today’s sending limit</h2>
        {limit ? (
          <>
            <p><b>{num(used)}</b> / {num(limit)} used</p>
            <progress value={Math.min(used, limit)} max={limit} aria-label="Daily sending limit used by active accounts" />
            {active.length < props.accounts.length && <small>From {num(active.length)} active {active.length === 1 ? "account" : "accounts"}</small>}
          </>
        ) : <p>{props.accounts.length ? "No active accounts" : "No email IDs connected yet."}</p>}
      </div>
      {ready ? <AccountList accounts={props.accounts} /> : <Setup {...props} />}
    </section>
  );
}

function campaignShortcut(recent: Awaited<ReturnType<typeof listCampaigns>>, scheduled: number) {
  if (!recent.length) return { href: "/campaigns/new", label: "Create campaign" };
  if (scheduled) {
    const upcoming = scheduled === 1 && recent.find((c) => c.status === "scheduled");
    return {
      href: "/campaigns?status=scheduled",
      label: "View scheduled campaigns",
      detail: upcoming && upcoming.scheduledAt
        ? `Your campaign is scheduled for ${toRow(upcoming).when}. Results will appear here after it goes out.`
        : scheduled > 1 ? `You have ${num(scheduled)} campaigns scheduled. Track their results here after they go out.` : undefined,
    };
  }
  const draft = recent.find((c) => c.status === "draft");
  if (draft) return { href: `/campaigns/${draft.id}`, label: "Continue draft" };
  return { href: "/campaigns", label: "View campaigns" };
}

export default async function Dashboard({ searchParams }: PageProps<"/dashboard">) {
  const { workspace, role } = await requireUser();
  const [accounts, recent, { days, scheduled, address, audience }, { done }] = await Promise.all([
    accountsWithUsage(workspace.id), listCampaigns(workspace.id, 5), dashboard(workspace.id), searchParams,
  ]);
  return (
    <div className="dashboard">
      <header className="dashboard-title">
        <h1>Dashboard</h1>
        <div className="row">
          {audience && <Link className="btn outline" href="/contacts/import"><Icon name="upload" size={17} />Import contacts</Link>}
          <Link className="btn" href="/campaigns/new"><Icon name="plus" size={18} />New campaign</Link>
        </div>
      </header>
      {/* For example "Your 7-day trial has started." after a payment. */}
      <Done text={done} />
      <div className="dashboard-summary">
        <SendsChart days={days} hasCampaigns={recent.length > 0} shortcut={campaignShortcut(recent, scheduled)} />
        <SendingAccounts accounts={accounts} address={address} audience={audience} manager={role !== "member"} />
      </div>
      {recent.length > 0 && (
        <section className="panel flush recent-campaigns">
          <div className="panel-heading">
            <h2>Recent campaigns</h2>
            {scheduled > 0 && <Link className="scheduled-count" href="/campaigns?status=scheduled"><Icon name="calendar" size={15} />{num(scheduled)} scheduled</Link>}
            <Link href="/campaigns" className="link">View all <Icon name="arrow" size={16} /></Link>
          </div>
          <CampaignTable rows={recent.map(toRow)} />
        </section>
      )}
    </div>
  );
}
