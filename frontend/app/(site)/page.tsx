import Link from "next/link";
import { SendsChart } from "@/components/SendsChart";
import { CampaignTable } from "@/components/ui";
import { campaigns, week } from "@/lib/sample";

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <h1>Smarter email campaigns. Better business reach.</h1>
            <p>Write a campaign, choose who gets it, and see what happened next. MailVanta keeps the whole job in one place.</p>
            <div className="row"><Link className="btn light" href="/register">Start free</Link><Link className="btn ghost" href="/dashboard">See the dashboard</Link></div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="mail-back" />
            <div className="mail">
              <div className="mail-top"><b>Winter webinar invite</b><span>To: Newsletter</span></div>
              <div className="mail-body"><h2>Save your seat for 14 January</h2><i /><i /><i className="short" /><span className="mail-cta">Reserve my seat</span></div>
            </div>
            <div className="sent-chip"><em />Scheduled for 09:00</div>
          </div>
        </div>
      </section>

      <section id="product" className="wrap feature">
        <div><h2>From blank page to inbox in three steps</h2><p>Set the details, write the message, review it. The preview updates as you type, and every email carries an unsubscribe link.</p><Link className="link" href="/campaigns/new">Try the campaign builder</Link></div>
        <ol className="steps-art"><li><b>Details</b>Name it, pick a sender and a list.</li><li><b>Message</b>Write once, preview on desktop and phone.</li><li><b>Review</b>Check everything, then schedule.</li></ol>
      </section>

      <section className="wrap feature flip">
        <div><h2>Know which days your email works hardest</h2><p>Volume, opens and clicks sit side by side, so next week’s plan starts from this week’s results.</p><Link className="link" href="/dashboard">Open the dashboard</Link></div>
        <div className="panel"><h3>Emails sent, last 7 days</h3><SendsChart days={week} /></div>
      </section>

      <section className="wrap wide">
        <h2>Every campaign on one page</h2>
        <p>Drafts, scheduled sends and finished campaigns, with the numbers that matter beside each one.</p>
        <div className="panel flush"><CampaignTable rows={campaigns.slice(0, 4)} /></div>
        <p className="fine">Screens show sample data.</p>
      </section>

      <section className="wrap closing"><h2>Send your first campaign with MailVanta</h2><Link className="btn light" href="/register">Create an account</Link></section>
    </>
  );
}
