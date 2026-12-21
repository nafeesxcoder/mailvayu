import Link from "next/link";
import { PAID_PLANS, PLANS, TRIAL_DAYS } from "@mailvanta/backend/plans";
import { Icon } from "@/components/Icon";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

const features = [
  { icon: "account", title: "Many email IDs, one campaign", text: "Connect Gmail, Google Workspace, Microsoft 365, Zoho or any SMTP address. MailVanta shares every campaign between them and keeps each one inside its own daily limit." },
  { icon: "inbox", title: "Every reply in one inbox", text: "Replies from all your email IDs land in one place, linked to the campaign they answer. Reply from MailVanta and mark who’s interested." },
  { icon: "contacts", title: "Lists you can trust", text: "Import a CSV from Excel or Google Sheets. Repeated and broken addresses are caught, and anyone who unsubscribed never gets emailed again." },
  { icon: "campaign", title: "Sending that looks after you", text: "Emails go out spaced over the day, temporary failures are retried, and bounces stop future sends, so your email IDs stay healthy." },
] as const;

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">Email campaigns for growing teams</p>
            <h1>Smarter email campaigns. Better business reach.</h1>
            <p>Send from many email IDs at once, keep every reply in one inbox, and pay in rupees. MailVanta does the careful parts for you.</p>
            <div className="row"><Link className="btn light" href="/register">Try {TRIAL_DAYS} days for ₹1</Link><Link className="btn ghost" href="/pricing">See pricing</Link></div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="flow">
              <div className="flow-card"><b>One campaign</b><i /><i className="short" /></div>
              <div className="flow-lines"><span /><span /><span /></div>
              <div className="flow-ids">
                {["Email ID 1", "Email ID 2", "Email ID 3"].map((id) => <div key={id}><em />{id}<small>within its daily limit</small></div>)}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="product" className="wrap features">
        <h2>Everything a campaign needs, nothing it doesn’t</h2>
        <div className="feature-grid">
          {features.map((f) => (
            <article key={f.title} className="feature-card">
              <span className="feature-icon"><Icon name={f.icon} /></span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="wrap feature">
        <div><h2>From blank page to inbox in three steps</h2><p>Name the campaign and choose who gets it, write the message with personal touches like the person’s first name, then review and send now or at a set time. Every email carries your postal address and a one-click unsubscribe link, as the law expects.</p><Link className="link" href="/register">Create your account</Link></div>
        <ol className="steps-art"><li><b>Details</b>List, email IDs and tracking.</li><li><b>Message</b>Write once, preview on desktop and phone.</li><li><b>Review</b>Send a test, then send or schedule.</li></ol>
      </section>

      <section className="wrap wide">
        <h2>Simple plans in rupees</h2>
        <p>Every plan includes unlimited contacts and emails. Plans differ in how many email IDs you can connect.</p>
        <div className="mini-plans">
          {PAID_PLANS.map((p) => <Link key={p.id} href="/pricing" className={p.id === "pro" ? "mini-plan featured" : "mini-plan"}><b>{p.name}</b><span>{inr(p.monthly)}<small>/month</small></span><small>{p.maxAccounts} email IDs</small></Link>)}
        </div>
        <p className="fine">Prices plus 18% GST. Start with a {TRIAL_DAYS}-day trial for ₹1 with {PLANS.trial.maxAccounts} email IDs.</p>
      </section>

      <section className="wrap closing"><h2>Send your first campaign with MailVanta</h2><Link className="btn light" href="/register">Start for ₹1</Link></section>
    </>
  );
}
