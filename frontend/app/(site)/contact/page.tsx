import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import Image from "next/image";
import Link from "next/link";
import { company } from "@mailvanta/backend/site";
import { connection } from "next/server";
import { ContactForm } from "@/components/ContactForm";
import { Icon } from "@/components/Icon";
import "./contact.css";

export const metadata: Metadata = pageMeta("/contact", "Contact us", "Questions about MailVayu, help setting up, or plans for your agency. We reply within one working day.");

export default async function Contact() {
  await connection();
  const c = company();
  return (
    <>
      <section className="contact-page" aria-labelledby="contact-title">
        <div className="wrap contact-layout">
          <header className="contact-intro">
            <p className="kicker">Contact us</p>
            <h1 id="contact-title">Let’s <span>talk.</span></h1>
            <p className="contact-copy">Need help setting up your email accounts, choosing a plan or exploring a partnership?</p>
            <Image
              className="contact-art"
              src="/brand/contact-support.webp"
              width={1536}
              height={1024}
              sizes="(max-width: 820px) 40vw, (max-width: 1360px) 45vw, 560px"
              loading="eager"
              alt=""
            />
          </header>
          <ContactForm />
        </div>
      </section>
      <section className="wrap contact-help" aria-label="More ways to get help">
        <div>
          <Icon name="help" size={22} />
          <h2>Quick answers</h2>
          <p>Check sending limits, billing details and campaign settings.</p>
          <Link className="link" href="/faq">Browse FAQs <Icon name="arrow" size={16} /></Link>
        </div>
        <div>
          <Icon name="account" size={22} />
          <h2>Already a customer?</h2>
          <p>Log in to get help with your account, or reply to an email from us.</p>
          <Link className="link" href="/login">Log in <Icon name="arrow" size={16} /></Link>
        </div>
        <div>
          <Icon name="workspace" size={22} />
          <h2>{c.legalName}</h2>
          {c.address || c.email || c.phone ? (
            <address>
              {c.address && <p>{c.address}</p>}
              {c.email && <a className="link" href={`mailto:${c.email}`}>{c.email}</a>}
              {c.phone && <a className="link" href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}>{c.phone}</a>}
            </address>
          ) : (
            <p>Learn why we built MailVayu and how we protect your data.</p>
          )}
          <Link className="link" href="/about">About us <Icon name="arrow" size={16} /></Link>
        </div>
      </section>
    </>
  );
}
