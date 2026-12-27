import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { accountsWithUsage } from "@mailvanta/backend/accounts";
import { campaignProblems, getCampaign, getSettings, waitingReason } from "@mailvanta/backend/campaigns";
import { getLists, notEmailedCounts } from "@mailvanta/backend/contacts";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Builder } from "@/components/Builder";
import { Done } from "@/components/contacts/ContactsNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Badge, num, PageHead, pct, Stats } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { changeCampaign, copyCampaign, deleteCampaign } from "@/lib/campaigns/actions";
import { campaignStatusLabel } from "@/lib/campaigns/format";

export const metadata: Metadata = { title: "Email" };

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
    const [accounts, lists, settings] = await Promise.all([accountsWithUsage(ws), getLists(ws), getSettings(ws)]);
    const fresh = await notEmailedCounts(ws);
    return (
      <>
        <Done text={done} />
        <Builder id={c.id} status={c.status} scheduledAt={c.scheduledAt?.toISOString() ?? null} postalAddress={settings.postalAddress} files={c.files}
          actions={c.status === "scheduled" && <><Action id={c.id} action="unschedule" label="Move back to draft" /><Action id={c.id} action="cancel" label="Cancel campaign" confirm="Cancel this scheduled campaign? Nobody will get it." /></>}
          initial={{ name: c.name, listId: c.listId ?? "", accountIds: c.accountIds, subject: c.subject, heading: c.heading, body: c.body, buttonText: c.buttonText, buttonUrl: c.buttonUrl, trackOpens: c.trackOpens, trackClicks: c.trackClicks }}
          senders={accounts.map((a) => ({ id: a.id, email: a.email, dailyLimit: a.todayLimit, used: Number(a.used), problem: a.status === "active" ? null : a.status === "paused" ? "Paused" : a.lastError ?? "Needs attention" }))}
          lists={lists.map((l) => ({ id: l.id, name: l.name, size: l.size, fresh: fresh[l.id] ?? 0 }))} />
      </>
    );
  }

  const [problems, waiting] = await Promise.all([campaignProblems(ws, c.id), c.status === "sending" ? waitingReason(ws, c.id) : null]);
  const s = c.stats;
  const progress = s.total ? s.total - s.pending : 0;
  return (
    <>
      <PageHead back={{ href: "/campaigns", label: "Send emails" }} title={c.name || "Untitled email"}
        text={<><Badge>{campaignStatusLabel[c.status]}</Badge>{c.subject && c.subject !== c.name && <span>{c.subject}</span>}</>}
        action={<div className="row">
          {c.status === "sending" && <Action id={c.id} action="pause" label="Pause" />}
          {c.status === "paused" && <Action id={c.id} action="resume" label="Resume" />}
          {(c.status === "sending" || c.status === "paused") && <Action id={c.id} action="cancel" label="Cancel" confirm="Stop this campaign for good? People who haven’t got it yet won’t." />}
          {(c.status === "completed" || c.status === "cancelled") && <form action={copyCampaign}><input type="hidden" name="id" value={c.id} /><button className="btn outline" title="Opens a copy as a new draft to change and send">Send again</button></form>}
          {(c.status === "completed" || c.status === "cancelled") && <form action={deleteCampaign}><input type="hidden" name="id" value={c.id} /><ConfirmButton message="Delete this campaign and its results?">Delete</ConfirmButton></form>}
        </div>} />
      <Done text={done} />
      {/* While it sends, the numbers and the status keep up by themselves. */}
      {c.status === "sending" && <AutoRefresh />}
      {waiting && <p className="notice">{waiting}</p>}
      {c.status === "paused" && <p className="notice">Paused. Nobody else gets this campaign until you resume it.</p>}
      <section className="panel usage">
        <div><p><b>{num(progress)} of {num(s.total)}</b> handled{s.pending ? `, ${num(s.pending)} still to send` : ""}</p><progress value={progress} max={s.total || 1} aria-label="Campaign progress" />
          {c.status === "sending" && <p className="fine">This page updates by itself while the campaign sends.</p>}</div>
      </section>
      {/* Opens and clicks are only counted when the campaign tracked them; otherwise they say Off, not 0%. */}
      <Stats items={[["Sent", num(s.sent), "sent"], ["Opened", c.trackOpens ? pct(s.opened, s.sent) : "Off", "open"], ["Clicked", c.trackClicks && c.buttonUrl ? pct(s.clicked, s.sent) : "Off", "pointer"], ["Replied", num(s.replied), "reply"]]} />
      <Stats compact items={[["Bounced", num(s.bounced)], ["Unsubscribed", num(s.unsubscribed)], ["Failed", num(s.failed)], ["Still to send", num(s.pending)]]} />
      <p className="row bar"><Link className="btn outline small" href={`/sent?c=${c.id}&r=yes`}>Replies ({pct(s.replied, s.sent)})</Link> <Link className="btn outline small" href={`/sent?c=${c.id}&r=no`}>No reply yet</Link></p>
      {c.files.length > 0 && <p className="fine bar">Sent with {c.files.length === 1 ? "1 attachment" : `${c.files.length} attachments`}: {c.files.map((f) => f.filename).join(", ")}</p>}
      <div className="cols">
        <section className="panel flush"><h2>Sent by email ID</h2>
          {c.perAccount.length ? <div className="table-wrap"><table className="compact"><thead><tr><th>Email ID</th><th className="n">Sent</th></tr></thead>
            <tbody>{c.perAccount.map((a) => <tr key={a.email}><td>{a.email}</td><td className="n">{num(a.sent)}</td></tr>)}</tbody></table></div>
            : <p className="fine pad">{s.sent ? "No account breakdown available." : "Nothing sent yet."}</p>}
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
