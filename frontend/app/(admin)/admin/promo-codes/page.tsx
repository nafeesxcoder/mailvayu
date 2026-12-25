import { listPromoCodes } from "@mailvanta/backend/admin";
import { promoPrice } from "@mailvanta/backend/billing";
import { PAID_PLANS } from "@mailvanta/backend/plans";
import { dateOnly } from "@/components/admin/AdminNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, PageHead } from "@/components/ui";
import { deletePromoCode, savePromoCode, setPromoActive } from "@/lib/admin/actions";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";

export const generateMetadata = () => adminTitle("Promo codes · Admin");
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const back = "/admin/promo-codes";

/** Promo codes: a discount for a number of days, which customers type on the Billing page. */
export default async function PromoCodes({ searchParams }: PageProps<"/admin/promo-codes">) {
  const user = await requirePlatformAdmin();
  const [codes, { done }] = await Promise.all([listPromoCodes(user), searchParams]);
  return (
    <>
      <PageHead title="Promo codes" text="Give customers a discount for a number of days. They pay the lower price for those days when their plan starts, then the normal monthly price." />
      <Done text={done} />
      <section className="panel admin-actions">
        <h2>Make a promo code</h2>
        <form action={savePromoCode} className="inline-form">
          <input type="hidden" name="back" value={back} />
          <label>Code<input name="code" required minLength={3} maxLength={30} pattern={"[A-Za-z0-9_\\-]+"} autoComplete="off" /></label>
          <label>Discount (%)<input name="percentOff" type="number" required min={1} max={100} defaultValue={50} /></label>
          <label>For how many days<input name="days" type="number" required min={1} max={365} defaultValue={30} /></label>
          <button className="btn small">Save code</button>
        </form>
        <p className="fine">Saving a code that already exists changes it: plans started afterwards get the new discount, and plans already started keep theirs. Each workspace can use a code once. A 100% code still takes ₹1, which Razorpay needs to set up auto-pay. UPI takes up to ₹15,000 at a time.</p>
      </section>
      <section className="panel flush">
        {codes.length === 0 ? <div className="empty"><h2>No promo codes yet</h2><p>Make one above, then share it with customers.</p></div> : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Promo codes"><table className="records">
            <thead><tr><th>Code</th><th>Discount</th><th>Customers pay at the start</th><th className="n">Used</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{codes.map((c) => (
              <tr key={c.code}>
                <td className="record-name"><strong>{c.code}</strong><small>Made {dateOnly(c.createdAt)}</small></td>
                <td data-label="Discount">{c.percentOff}% off for {c.days} {c.days === 1 ? "day" : "days"}</td>
                <td data-label="Customers pay at the start"><small>{PAID_PLANS.map((p) => `${p.name} ${inr(promoPrice(p.id, c))}`).join(" · ")}</small></td>
                <td className="n" data-label="Used">{c.used}</td>
                <td data-label="Status"><Badge>{c.active ? "Active" : "Off"}</Badge></td>
                <td className="record-actions"><div className="row end">
                  <form action={setPromoActive}><input type="hidden" name="code" value={c.code} /><input type="hidden" name="back" value={back} /><input type="hidden" name="active" value={c.active ? "false" : "true"} />
                    <button className="btn outline small">{c.active ? "Turn off" : "Turn on"}</button></form>
                  {c.used === 0 && <form action={deletePromoCode}><input type="hidden" name="code" value={c.code} /><input type="hidden" name="back" value={back} />
                    <ConfirmButton className="btn outline danger small" message={`Delete the promo code ${c.code}?`}>Delete</ConfirmButton></form>}
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
