import { HeroStamp } from "@/components/HeroStamp";
import Link from "next/link";
import { notFound } from "next/navigation";
import { notesFor, workspaceDetail } from "@mailvanta/backend/admin";
import { billingLabel, dateOnly, dateTime } from "@/components/admin/AdminNav";
import { statusLabel } from "@/components/accounts/labels";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Icon } from "@/components/Icon";
import { Badge, num, pct, Stats } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { addNote, blockUser, deleteWs, extendTrial, pauseEmailId, pauseWorkspace, giveFreePlan, removeFreePlan, transferOwner } from "@/lib/admin/actions";
import { campaignStatusLabel } from "@/lib/campaigns/format";

export const generateMetadata = () => adminTitle("Workspace · Admin");

export default async function WorkspaceAdmin({ params, searchParams }: PageProps<"/admin/workspaces/[id]">) {
  const user = await requirePlatformAdmin();
  const [{ id }, { done }] = await Promise.all([params, searchParams]);
  const d = await workspaceDetail(user, id);
  if (!d) notFound();
  const notes = await notesFor(user, "workspace", id);
  const { ws, stats: s } = d;
  const back = `/admin/workspaces/${ws.id}`;
  const hidden = <><input type="hidden" name="id" value={ws.id} /><input type="hidden" name="back" value={back} /></>;
  return (
    <>
      <header className="page-head"><div><HeroStamp art="about" /><Link className="link back" href="/admin/workspaces"><Icon name="back" size={16} />Workspaces</Link><h1>{ws.name}</h1>
        <p><Badge>{ws.status === "paused" ? "Paused" : "Active"}</Badge> <span className="fine">{ws.plan[0].toUpperCase() + ws.plan.slice(1)} plan · {billingLabel[ws.billingStatus]} · created {dateOnly(ws.createdAt)}</span></p></div></header>
      <Done text={done} />
      {ws.status === "paused" && <p className="notice bad">Paused: {ws.pausedReason}</p>}
      <Stats items={[["Sent, 30 days", num(s.sent)], ["Bounced", pct(s.bounced, s.sent)], ["Unsubscribed", pct(s.unsubscribed, s.sent)], ["Replied", pct(s.replied, s.sent)]]} />

      <div className="cols">
        <section className="panel admin-actions">
          <h2>Actions</h2>
          {ws.status === "paused"
            ? <form action={pauseWorkspace}>{hidden}<input type="hidden" name="paused" value="false" /><button className="btn">Resume workspace</button></form>
            : <form action={pauseWorkspace} className="inline-form">{hidden}<input type="hidden" name="paused" value="true" />
                <label>Reason for pausing<input name="reason" required maxLength={300} placeholder="High bounce rate. Contact support." /></label>
                <ConfirmButton message={`Pause ${ws.name}? Its campaigns stop sending at once.`}>Pause workspace</ConfirmButton></form>}
          <form action={giveFreePlan} className="inline-form">{hidden}
            <label>Free plan<select name="plan" defaultValue={ws.plan === "trial" ? "max" : ws.plan === "business" ? "max" : ws.plan}><option value="starter">Starter</option><option value="growth">Growth</option><option value="pro">Pro</option><option value="max">Max</option></select></label>
            <button className="btn outline">{ws.billingStatus === "manual" ? "Change free plan" : "Give free plan"}</button>
            <small className="fine">Never billed, no end date. For family, friends or partners.</small>
          </form>
          {ws.billingStatus === "manual" && <form action={removeFreePlan}>{hidden}<ConfirmButton className="btn outline danger small" message={`Remove the free plan from ${ws.name}? They will need to pay to send again.`}>Remove free plan</ConfirmButton></form>}
          {ws.billingStatus === "trialing" && <form action={extendTrial} className="inline-form">{hidden}
            <label>Extend trial by (days)<input name="days" type="number" min={1} max={60} defaultValue={7} /></label>
            <button className="btn outline">Extend trial</button>
            <small className="fine">Trial ends {dateTime(ws.trialEndsAt)}</small>
          </form>}
          {ws.subscriptionId && <p className="fine">Razorpay subscription: {ws.subscriptionId}{ws.currentPeriodEnd ? `, paid until ${dateOnly(ws.currentPeriodEnd)}` : ""}{ws.cancelAtPeriodEnd ? ", cancels at period end" : ""}</p>}
        </section>
        <section className="panel flush"><h2>Members</h2>
          <div className="table-wrap"><table className="compact records"><thead><tr><th>Person</th><th>Role</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{d.people.map((p) => (
              <tr key={p.id}><td className="record-name"><Link className="row-link" href={`/admin/users/${p.id}`}><strong>{p.name}</strong><small>{p.email}{!p.confirmed && " · not confirmed"}</small></Link></td><td data-label="Role">{p.role}{p.disabledAt && <> <Badge>Blocked</Badge></>}</td>
                <td className="record-actions">{p.id !== user.id && <form action={blockUser}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="blocked" value={p.disabledAt ? "false" : "true"} />
                  {p.disabledAt ? <button className="btn outline small">Unblock</button> : <ConfirmButton className="btn outline danger small" message={`Block ${p.email}? They are logged out and can’t log in.`}>Block</ConfirmButton>}</form>}</td></tr>
            ))}</tbody></table></div>
        </section>
      </div>

      <section className="panel flush"><h2>Email IDs</h2>
        {d.accounts.length ? <div className="table-wrap"><table className="records"><thead><tr><th>Email ID</th><th>Provider</th><th>Status</th><th className="n">Daily limit</th><th>Last problem</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{d.accounts.map((a) => <tr key={a.id}><td className="record-name">{a.email}</td><td data-label="Provider">{a.provider.replace("_", " ")}</td><td data-label="Status"><Badge>{statusLabel[a.status]}</Badge></td><td className="n" data-label="Daily limit">{num(a.dailyLimit)}</td><td data-label="Last problem">{a.lastError ?? "–"}</td>
            <td className="record-actions"><form action={pauseEmailId}><input type="hidden" name="accountId" value={a.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="paused" value={a.status === "paused" ? "false" : "true"} />
              {a.status === "paused" ? <button className="btn outline small">Resume</button> : <ConfirmButton className="btn outline danger small" message={`Pause ${a.email}? It stops sending until resumed.`}>Pause</ConfirmButton>}</form></td></tr>)}</tbody></table></div>
          : <p className="fine pad">No email IDs connected.</p>}
      </section>
      <section className="panel flush"><h2>Recent campaigns</h2>
        {d.recent.length ? <div className="table-wrap"><table className="records"><thead><tr><th>Campaign</th><th>Status</th><th className="n">Sent</th><th>Created</th></tr></thead>
          <tbody>{d.recent.map((c) => <tr key={c.id}><td className="record-name"><strong>{c.name || "Untitled"}</strong><small>{c.subject}</small></td><td data-label="Status"><Badge>{campaignStatusLabel[c.status]}</Badge></td><td className="n" data-label="Sent">{num(c.sent)}</td><td data-label="Created">{dateOnly(c.createdAt)}</td></tr>)}</tbody></table></div>
          : <p className="fine pad">No campaigns yet.</p>}
      </section>
      <div className="cols">
        <section className="panel admin-actions">
          <h2>Owner</h2>
          {d.people.filter((p) => p.role !== "owner").length
            ? <form action={transferOwner} className="inline-form">{hidden}
                <label>New owner<select name="userId">{d.people.filter((p) => p.role !== "owner").map((p) => <option key={p.id} value={p.id}>{p.name} ({p.email})</option>)}</select></label>
                <ConfirmButton className="btn outline" message="Make this person the owner? The current owner becomes an admin.">Transfer ownership</ConfirmButton>
              </form>
            : <p className="fine">Only the owner is in this workspace. Invite someone before transferring it.</p>}
          <h2>Delete workspace</h2>
          <form action={deleteWs} className="inline-form">{hidden}
            <label>Type <b>{ws.name}</b> to confirm<input name="confirm" autoComplete="off" required /></label>
            <ConfirmButton message={`Delete ${ws.name} with all its contacts, campaigns and email IDs? This can’t be undone.`}>Delete for good</ConfirmButton>
          </form>
          <p className="fine">Members with no other workspace are deleted too. Cancel any Razorpay subscription first.</p>
        </section>
        <section className="panel admin-actions">
          <h2>Notes</h2>
          <form action={addNote} className="stack"><input type="hidden" name="targetType" value="workspace" /><input type="hidden" name="targetId" value={ws.id} /><input type="hidden" name="back" value={back} />
            <textarea name="note" rows={3} maxLength={2000} required placeholder="Only platform admins see notes." /><button className="btn outline small">Add note</button></form>
          {notes.length ? <ul className="mini">{notes.map((n) => <li key={n.id}><span>{n.note}</span><small className="fine">{n.authorEmail} · {dateTime(n.createdAt)}</small></li>)}</ul> : <p className="fine">No notes yet.</p>}
        </section>
      </div>

      <section className="panel flush"><h2>Admin history</h2>
        {d.history.length ? <div className="table-wrap"><table className="compact records"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
          <tbody>{d.history.map((h) => <tr key={h.id}><td className="record-name">{dateTime(h.createdAt)}</td><td data-label="Who">{h.actorEmail}</td><td data-label="What">{h.action}{h.detail && `: ${h.detail}`}</td></tr>)}</tbody></table></div>
          : <p className="fine pad">No admin changes yet.</p>}
      </section>
    </>
  );
}
