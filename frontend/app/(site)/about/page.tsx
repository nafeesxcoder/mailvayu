import type { Metadata } from "next";
import Link from "next/link";
import { company } from "@mailvanta/backend/site";
import { connection } from "next/server";
import "../pages.css";

export const metadata: Metadata = { title: "About", description: "Why MailVanta exists and how it works for growing teams in India and beyond." };

export default async function About() {
  await connection();
  const c = company();
  return (
    <>
      <section className="wrap page-hero"><p className="kicker">About</p><h1>Email outreach without the busywork</h1>
        <p>MailVanta helps growing businesses and agencies reach customers by email, from many email IDs at once, with every reply in one place.</p></section>
      <section className="wrap doc">
        <h2>Why we built it</h2>
        <p>Sending to hundreds of customers from one mailbox runs into daily limits fast, and juggling several mailboxes means replies get lost. Tools that solve this are often priced in dollars and built for someone else’s market.</p>
        <p>MailVanta shares each campaign across your email IDs, keeps each one inside a safe daily limit, and brings every reply back into one inbox, with plans priced in rupees.</p>
        <h2>How we think about email</h2>
        <ul>
          <li>Send to people who want to hear from you, and make it easy for anyone to say no.</li>
          <li>Protect your email IDs: pace sending, respect limits, stop at bounces.</li>
          <li>Keep your data yours: it stays in your workspace, and your passwords stay encrypted.</li>
        </ul>
        <h2>Who we are</h2>
        <p>MailVanta is run by {c.legalName}{c.address ? `, ${c.address}` : ""}. We’d love to hear from you: <Link className="link" href="/contact">get in touch</Link>.</p>
      </section>
    </>
  );
}
