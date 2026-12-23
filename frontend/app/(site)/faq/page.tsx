import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "../PageHero";
import { faqGroups as groups } from "../faq-data";

export const metadata: Metadata = { title: "Questions and answers", description: "Answers about MailVayu: email IDs, sending limits, replies, pricing, the ₹1 trial, cancelling and your data." };

export default function Faq() {
  return (
    <>
      <PageHero art="faq" label="Help" title={<>Questions and <span>answers</span></>}>
        Can’t find what you need? <Link className="link" href="/contact">Send us a message</Link>.
      </PageHero>
      <section className="wrap faq">
        {groups.map(([title, items]) => (
          <div key={title} className="faq">
            <h2>{title}</h2>
            {items.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}{q === "Do you give refunds?" && <> <Link className="link" href="/refund">Refund policy</Link></>}</p></details>)}
          </div>
        ))}
      </section>
    </>
  );
}
