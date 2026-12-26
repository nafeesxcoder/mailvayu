import type { Metadata } from "next";
import { JsonLd, faqLd, pageMeta } from "@/lib/seo";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { PageHero } from "../PageHero";
import { faqGroups as groups } from "../faq-data";

export const metadata: Metadata = pageMeta("/faq", "Questions and answers", "Answers about MailVayu: email IDs, sending limits, replies, pricing, the ₹1 trial, cancelling and your data.");

export default function Faq() {
  return (
    <>
      <JsonLd data={faqLd(groups.flatMap(([, items]) => items))} />
      <PageHero art="faq" label="Help" title={<>Questions and <span>answers</span></>}>
        Can’t find what you need? <Link className="link" href="/contact">Send us a message</Link>.
      </PageHero>
      <div className="wrap faq-layout">
        <nav aria-label="Help topics">
          <h2>Topics</h2>
          {groups.map(([title], i) => <a key={title} href={`#topic-${i}`}>{title}<Icon name="next" size={15} /></a>)}
        </nav>
        <div className="faq-content">
          {groups.map(([title, items], i) => (
            <section key={title} id={`topic-${i}`} className="faq">
              <h2>{title}</h2>
              {items.map(([q, a]) => (
                <details key={q}>
                  <summary>{q}<Icon name="next" size={18} /></summary>
                  <p>{a}{q === "Do you give refunds?" && <> <Link className="link" href="/refund">Refund policy</Link></>}</p>
                </details>
              ))}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
