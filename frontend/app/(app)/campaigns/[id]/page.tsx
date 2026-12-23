import { HeroStamp } from "@/components/HeroStamp";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listAccounts } from "@mailvanta/backend/accounts";
import { campaignProblems, getCampaign, getSettings, waitingReason } from "@mailvanta/backend/campaigns";
import { getLists } from "@mailvanta/backend/contacts";
import { Builder } from "@/components/Builder";
import { Done } from "@/components/contacts/ContactsNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Icon } from "@/components/Icon";
import { Badge, num, pct, Stats } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { changeCampaign, deleteCampaign } from "@/lib/campaigns/actions";
import { campaignStatusLabel } from "@/lib/campaigns/format";

export const metadata: Metadata = { title: "Campaign" };

function Action({ id, action, label, confirm }: { id: string; action: string; label: string; confirm?: string }) {
  return (
    <form action={changeCampaign}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value={action} />
      {confirm ? <ConfirmButton message={confirm}>{label}</ConfirmButton> : <button className="btn outline">{label}</button>}
    </form>
  );
}

export default async function CampaignPage({ params, searchParams }: PageProps<"/campaigns/[id]">) {
  const user = await requireUser();
  const ws = user.workspace.id;
  const [{ id }, { done }] = await Promise.all([params, searchParams]);
  const c = await getCampaign(ws, id);
  if (!c) notFound();

  if (c.status === "draft" || c.status === "scheduled") {
    const [accounts, lists, settings] = await Promise.all([listAccounts(ws), getLists(ws), getSettings(ws)]);
    return (
      <>
        <Done text={done} />
        {c.status === "scheduled" && <div className="row bar"><Action id={c.id} action="unschedule" label="Move back to draft" /><Action id={c.id} action="cancel" label="Cancel campaign" confirm="Cancel this scheduled campaign? Nobody will get it." /></div>}
        <Builder id={c.id} status={c.status} scheduledAt={c.scheduledAt?.toISOString() ?? null} me={user.email} postalAddress={settings.postalAddress}
          initial={{ name: c.name, listId: c.listId ?? "", accountIds: c.accountIds, subject: c.subject, heading: c.heading, body: c.body, buttonText: c.buttonText, buttonUrl: c.buttonUrl, trackOpens: c.trackOpens, trackClicks: c.trackClicks }}
          senders={accounts.filter((a) => a.status === "active" || c.accountIds.includes(a.id)).map((a) => ({ id: a.id, email: a.email, dailyLimit: a.dailyLimit }))}
          lists={lists.map((l) => ({ id: l.id, name: l.name, size: l.size }))} />
      </>
    );
  }

  const [problems, waiting] = await Promise.all([campaignProblems(ws, c.id), c.status === "sending" ? waitingReason(ws, c.id) : null]);
  const s = c.stats;
  const progress = s.total ? s.total - s.pending : 0;
  return (
    <>
      <header className="page-head"><div><HeroStamp art="features" /><Link className="link back" href="/campaigns"><Icon name="back" size={16} />Campaigns</Link><h1>{c.name}</h1>
        <p><Badge>{campaignStatusLabel[c.status]}</Badge> <span className="fine">Subject: {c.subject}</span></p></div>
        <div className="row">
          {c.status === "sending" && <Action id={c.id} action="pause" label="Pause" />}
          {c.status === "paused" && <Action id={c.id} action="resume" label="Resume" />}
          {(c.status === "sending" || c.status === "paused") && <Action id={c.id} action="cancel" label="Cancel" confirm="Stop this campaign for good? People who haven’t got it yet won’t." />}
          {(c.status === "completed" || c.status === "cancelled") && <form action={deleteCampaign}><input type="hidden" name="id" value={c.id} /><ConfirmButton message="Delete this campaign and its results?">Delete</ConfirmButton></form>}
        </div>
      </header>
      <Done text={done} />
      {waiting && <p className="notice">{waiting}</p>}
      {c.status === "paused" && <p className="notice">Paused. Nobody else gets this campaign until you resume it.</p>}
      <section className="panel usage">
        <div><p><b>{num(progress)} of {num(s.total)}</b> handled{s.pending ? `, ${num(s.pending)} still to send` : ""}</p><progress value={progress} max={s.total || 1} aria-label="Campaign progress" /></div>
      </section>
      <Stats items={[["Sent", num(s.sent)], ["Opened", pct(s.opened, s.sent)], ["Clicked", pct(s.clicked, s.sent)], ["Replied", pct(s.replied, s.sent)]]} />
      <Stats items={[["Bounced", num(s.bounced)], ["Unsubscribed", num(s.unsubscribed)], ["Failed", num(s.failed)], ["Still to send", num(s.pending)]]} />
      <div className="cols">
        <section className="panel flush"><h2>Sent by email ID</h2>
          {c.perAccount.length ? <div className="table-wrap"><table className="compact"><thead><tr><th>Email ID</th><th className="n">Sent</th></tr></thead>
            <tbody>{c.perAccount.map((a) => <tr key={a.email}><td>{a.email}</td><td className="n">{num(a.sent)}</td></tr>)}</tbody></table></div>
            : <p className="fine pad">Nothing sent yet.</p>}
        </section>
        <section className="panel flush"><h2>Problems</h2>
          {problems.length ? <div className="table-wrap"><table className="compact"><thead><tr><th>Contact</th><th>What happened</th></tr></thead>
            <tbody>{problems.map((p) => <tr key={p.email}><td>{p.email}</td><td>{p.lastError}</td></tr>)}</tbody></table></div>
            : <p className="fine pad">No problems.</p>}
        </section>
      </div>
    </>
  );
}
