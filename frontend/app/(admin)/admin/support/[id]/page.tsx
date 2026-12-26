import Link from "next/link";
import { notFound } from "next/navigation";
import { REFUND_HOURS } from "@mailvanta/backend/billing";
import { PLANS, type PlanId } from "@mailvanta/backend/plans";
import { supportDetail, SUPPORT_TOPICS, type Topic } from "@mailvanta/backend/support";
import { billingLabel, dateOnly, dateTime } from "@/components/admin/AdminNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, num, PageHead } from "@/components/ui";
import { supportCancel, supportOpen, supportReply } from "@/lib/admin/actions";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import "../../../../(app)/support/support.css";

export const generateMetadata = () => adminTitle("Support request · Admin");
const LABEL: Record<string, string> = { open: "Waiting", answered: "Replied", closed: "Closed" };
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** One request: the conversation, a reply box, and the plan with what can be refunded under the 24-hour rule. */
export default async function AdminSupportRequest({ params, searchParams }: PageProps<"/admin/support/[id]">) {
  const viewer = await requirePlatformAdmin();
  const [{ id }, { done }] = await Promise.all([params, searchParams]);
  const d = await supportDetail(viewer, id);
  if (!d) notFound();
  const back = `/admin/support/${d.id}`;
  const hidden = <><input type="hidden" name="id" value={d.id} /><input type="hidden" name="back" value={back} /></>;
  const total = d.payments.reduce((t, p) => t + p.rupees, 0);
  return (
    <>
      <PageHead back={{ href: "/admin/support", label: "Support" }} title={SUPPORT_TOPICS[d.topic as Topic] ?? d.topic}
        text={<><Badge>{LABEL[d.status] ?? d.status}</Badge> <span className="fine">{d.name ?? "Deleted user"} · {d.email ?? "–"} · <Link className="link" href={`/admin/workspaces/${d.workspaceId}`}>{d.workspace}</Link></span></>} />
      <Done text={done} />
      <div className="cols">
        <div>
          <div className="support-thread">{d.messages.map((m) => (
            <article className="panel support-msg" key={m.id} data-staff={m.staff}>
              <header><b>{m.staff ? `MailVayu support${m.author ? ` (${m.author})` : ""}` : m.author ?? "Customer"}</b><small>{dateTime(m.createdAt)}</small></header>
              <p className="mail-text">{m.body}</p>
            </article>
          ))}</div>
          <section className="panel admin-actions">
            <h2>Reply</h2>
            <form action={supportReply} className="form">{hidden}
              <label>Your reply<textarea name="message" rows={5} maxLength={5000} required /></label>
              <label className="check-line"><input type="checkbox" name="close" /> Close the request after replying</label>
              <div className="row"><button className="btn small">Send reply</button></div>
            </form>
            <form action={supportOpen} className="row">{hidden}<input type="hidden" name="open" value={d.status === "closed" ? "true" : "false"} />
              <button className="btn outline small">{d.status === "closed" ? "Open again" : "Close without replying"}</button></form>
          </section>
        </div>
        <section className="panel support-plan admin-actions">
          <h2>Plan</h2>
          <dl>
            <dt>Plan</dt><dd>{PLANS[d.plan.plan as PlanId]?.name ?? d.plan.plan} · {billingLabel[d.plan.status] ?? d.plan.status}{d.plan.cancelAtPeriodEnd ? " · cancelled, stops at the end" : ""}</dd>
            {d.plan.currentPeriodEnd && <><dt>Paid until</dt><dd>{dateOnly(d.plan.currentPeriodEnd)}</dd></>}
            <dt>Can be refunded</dt><dd>{d.payments.length ? d.payments.map((p) => `${inr(p.rupees)} paid ${dateTime(p.at)}`).join(", ") : `Nothing paid in the ${REFUND_HOURS} hours before this request`}</dd>
            <dt>Emails sent since</dt><dd>{num(d.sent)} since {dateTime(d.since)}</dd>
          </dl>
          {d.live ? <div className="row">
            {d.payments.length > 0 && <form action={supportCancel}>{hidden}<input type="hidden" name="refund" value="true" />
              <ConfirmButton className="btn danger small" message={`Cancel the plan now and refund ${inr(total)}?`}>{`Cancel plan and refund ${inr(total)}`}</ConfirmButton></form>}
            <form action={supportCancel}>{hidden}<input type="hidden" name="refund" value="false" />
              <ConfirmButton className="btn outline small" message="Cancel the plan at the end of the time paid for, without a refund?">Cancel at the end of the paid time</ConfirmButton></form>
          </div> : <p className="fine">This workspace has no plan or trial to cancel.</p>}
          <p className="fine">The rule: cancelling within {REFUND_HOURS} hours of a payment refunds that payment. Refunds reach the card or UPI account within 5 to 7 working days. Anything not listed here can be refunded from the Razorpay dashboard.</p>
        </section>
      </div>
    </>
  );
}
