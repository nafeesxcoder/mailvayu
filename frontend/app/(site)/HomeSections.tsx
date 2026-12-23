import Link from "next/link";
import { Icon, type IconName } from "@/components/Icon";
import { homeFaq } from "./faq-data";
import "./home.css";

/** A small "go deeper" link under a home section. */
export function MoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <p className="more-link"><Link href={href}>{children} <Icon name="arrow" size={17} /></Link></p>;
}

const principles: { icon: IconName; title: string; text: string }[] = [
  { icon: "contacts", title: "People first", text: "Send to people who want to hear from you, and make it easy for anyone to say no." },
  { icon: "clock", title: "Healthy email IDs", text: "Pace sending, respect daily limits and stop at bounces, so your addresses keep their good name." },
  { icon: "admin", title: "Your data stays yours", text: "Everything stays in your workspace, and your email passwords are encrypted." },
];

export function HomeAbout() {
  return (
    <section className="wrap home-about">
      <div>
        <p className="kicker">About us</p>
        <h2>Built for teams that send from many email IDs</h2>
        <p>Sending to hundreds of customers from one mailbox runs into daily limits fast, and juggling several mailboxes means replies get lost. MailVayu shares each campaign across your email IDs and brings every reply back to one inbox, with plans priced in rupees.</p>
        <MoreLink href="/about">Read our story</MoreLink>
      </div>
      <ul>
        {principles.map((p) => (
          <li key={p.title}>
            <div className="about-band"><span><Icon name={p.icon} size={21} /></span><h3>{p.title}</h3></div>
            <p>{p.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function HomeFaq() {
  return (
    <section className="home-faq">
      <div className="wrap">
        <p className="kicker">FAQ</p>
        <h2>Questions people ask first</h2>
        <div className="home-faq-list">
          {homeFaq.map(([q, a]) => <details key={q}><summary>{q}<Icon name="plus" size={18} /></summary><p>{a}</p></details>)}
        </div>
        <MoreLink href="/faq">See all questions</MoreLink>
      </div>
    </section>
  );
}

export function HomeContact() {
  return (
    <section className="wrap home-contact">
      <span className="home-contact-icon"><Icon name="reply" size={26} /></span>
      <div>
        <h2>Have a question before you start?</h2>
        <p>Tell us what you need and we’ll get back to you, usually within one working day.</p>
      </div>
      <Link className="btn outline" href="/contact">Contact us <Icon name="arrow" size={17} /></Link>
    </section>
  );
}
