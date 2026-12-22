import type { Metadata } from "next";
import Link from "next/link";
import { company } from "@mailvanta/backend/site";
import { connection } from "next/server";
import { ContactForm } from "@/components/ContactForm";
import "../pages.css";

export const metadata: Metadata = { title: "Contact us", description: "Questions about MailVanta, help setting up, or plans for your agency. We reply within one working day." };

export default async function Contact() {
  await connection();
  const c = company();
  return (
    <>
      <section className="wrap page-hero"><p className="kicker">Contact</p><h1>Talk to us</h1><p>Questions about plans, help setting up your email IDs, or a partnership for your agency. We reply within one working day.</p></section>
      <section className="wrap contact-wrap">
        <ContactForm />
        <aside className="contact-card">
          <h2>Other ways to reach us</h2>
          <dl>
            {c.email && <><dt>Email</dt><dd><a className="link" href={`mailto:${c.email}`}>{c.email}</a></dd></>}
            {c.phone && <><dt>Phone</dt><dd><a className="link" href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}>{c.phone}</a></dd></>}
            <dt>Company</dt><dd>{c.legalName}</dd>
            {c.address && <><dt>Address</dt><dd>{c.address}</dd></>}
            <dt>Already a customer?</dt><dd><Link className="link" href="/login">Log in</Link> and use the same form, or reply to any email from us.</dd>
          </dl>
        </aside>
      </section>
    </>
  );
}
