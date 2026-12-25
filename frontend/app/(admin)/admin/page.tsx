import Link from "next/link";
import { overview } from "@mailvanta/backend/admin";
import { dateTime } from "@/components/admin/AdminNav";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, num, PageHead, pct, Stats } from "@/components/ui";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";

export const generateMetadata = () => adminTitle("Admin");
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default async function Admin({ searchParams }: PageProps<"/admin">) {
  const user = await requirePlatformAdmin();
  const [o, { done }] = await Promise.all([overview(user), searchParams]);
  const workerOk = o.workerAt && Date.now() - new Date(o.workerAt).getTime() < 5 * 60_000;
  // Razorpay's webhook keeps plans up to date: renewals, failed payments and cancellations made in Razorpay.
  const hookRefused = o.webhookRefusedAt && (!o.webhookAt || new Date(o.webhookRefusedAt) > new Date(o.webhookAt));
  const hookMissing = !o.webhookAt && o.workspaces.active + o.workspaces.trialing > 0;
  const hookUrl = `${process.env.APP_URL ?? ""}/api/billing/webhook`;
  return (
    <>
      <PageHead title="Overview" text="Everything happening on MailVayu." />
      <Done text={done} />
      {o.messagesWaiting > 0 && <p className="notice"><Link href="/admin/messages">{o.messagesWaiting} website {o.messagesWaiting === 1 ? "message is" : "messages are"} waiting for a reply.</Link></p>}
      {o.payments && hookRefused && <p className="notice bad">Razorpay’s last webhook was refused: its secret doesn’t match RAZORPAY_WEBHOOK_SECRET in backend/.env. Until they match, renewals, failed payments and cancellations don’t reach MailVayu.</p>}
      {o.payments && !hookRefused && hookMissing && <p className="notice bad">No webhook from Razorpay has arrived yet, although workspaces are paying. If you have just added it in Razorpay, this goes away after the next payment, renewal or cancellation. If not, add a webhook in Razorpay for {hookUrl} with the subscription events and the secret from RAZORPAY_WEBHOOK_SECRET.</p>}
      {!workerOk && <p className="notice bad">The sending worker hasn’t run {o.workerAt ? `since ${dateTime(o.workerAt)}` : "yet"}. Campaigns and inbox reading are stopped until it runs (npm run worker).</p>}
      <h2 className="section-title">Business</h2>
      <Stats items={[["Monthly revenue", inr(o.mrr)], ["Paying workspaces", num(o.workspaces.active)], ["In trial", num(o.workspaces.trialing)], ["Payment failed", num(o.workspaces.pastDue)]]} />
      <Stats compact items={[["Users", num(o.users.total)], ["New this week", num(o.users.newWeek)], ["Workspaces", num(o.workspaces.total)], ["Paused workspaces", num(o.workspaces.paused)]]} />
      <h2 className="section-title">Sending</h2>
      <Stats items={[["Sent, last 24 hours", num(o.sends.today)], ["Sent, last 30 days", num(o.sends.month)], ["Waiting to send", num(o.queue)], ["Campaigns sending", num(o.campaigns.sending)]]} />
      <Stats compact items={[["Bounce rate, 30 days", pct(o.sends.bounced, o.sends.month)], ["Unsubscribe rate", pct(o.sends.unsubscribed, o.sends.month)], ["Reply rate", pct(o.sends.replied, o.sends.month)], ["Account issues", num(o.accounts.error ?? 0)]]} />
      <div className="cols">
        <section className="panel flush"><h2>Workspaces to check</h2>
          {o.flagged.length ? <div className="table-wrap"><table className="compact records"><thead><tr><th>Workspace</th><th className="n">Sent</th><th className="n">Bounced</th><th className="n">Unsubscribed</th></tr></thead>
            <tbody>{o.flagged.map((w) => <tr key={w.id}><td className="record-name"><Link className="row-link" href={`/admin/workspaces/${w.id}`}><strong>{w.name}</strong><small>{w.owner}</small></Link></td><td className="n" data-label="Sent">{num(w.sent)}</td><td className="n" data-label="Bounced">{pct(w.bounced, w.sent)}</td><td className="n" data-label="Unsubscribed">{pct(w.unsubscribed, w.sent)}</td></tr>)}</tbody></table></div>
            : <p className="fine pad">No workspace has high bounce or unsubscribe rates. A workspace is listed here when, over 30 days and at least 50 emails, more than 5% bounce or more than 1% unsubscribe.</p>}
        </section>
        <section className="panel"><h2>Services</h2>
          <ul className="mini">
            <li><span>Sending worker</span><Badge>{workerOk ? "Active" : "Needs attention"}</Badge></li>
            {o.payments && <li><span>Razorpay webhook</span><Badge>{hookRefused || hookMissing ? "Needs attention" : o.webhookAt ? "Active" : "Not received yet"}</Badge></li>}
            <li><span>Email IDs connected</span><b>{num(Object.values(o.accounts).reduce((t, n) => t + n, 0))}</b></li>
            <li><span>Campaigns scheduled</span><b>{num(o.campaigns.scheduled)}</b></li>
            <li><span>Billing set by admin</span><b>{num(o.workspaces.manual)}</b></li>
          </ul>
          <p className="fine">Last worker run: {dateTime(o.workerAt)}</p>
          {o.payments && <p className="fine">Last Razorpay webhook: {dateTime(o.webhookAt)}</p>}
        </section>
      </div>
    </>
  );
}
