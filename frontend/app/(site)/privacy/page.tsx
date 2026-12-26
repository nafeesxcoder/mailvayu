import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import Link from "next/link";
import { company } from "@mailvanta/backend/site";
import { connection } from "next/server";
import { PageHero } from "../PageHero";

export const metadata: Metadata = pageMeta("/privacy", "Privacy policy", "What personal data MailVayu collects, why, and your rights.");

export default async function Privacy() {
  await connection();
  const c = company();
  const contact = c.email ? <a className="link" href={`mailto:${c.email}`}>{c.email}</a> : <Link className="link" href="/contact">our contact page</Link>;
  return (
    <>
      <PageHero art="privacy" label="Legal" title={<>Privacy <span>policy</span></>}>
        Last updated {c.updated}
      </PageHero>
      <section className="wrap doc">
        <p>This policy explains how {c.legalName} (“MailVayu”, “we”) handles personal data. It follows India’s Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000.</p>

        <h2>Two kinds of data</h2>
        <ul>
          <li><b>Your account data:</b> your name, email, password (stored only as a one-way hash), workspace details, billing status and how you use the app. We decide how this is used.</li>
          <li><b>Data you put into MailVayu:</b> your contacts, campaigns, connected email IDs and mail. You decide how it is used; we process it only to run the service for you.</li>
        </ul>

        <h2>What we collect and why</h2>
        <ul>
          <li>Account details, to create and secure your account and contact you about it.</li>
          <li>Passwords or sign-in tokens for your email IDs, encrypted, only to send and read mail for you.</li>
          <li>Whether a campaign email was opened or a link was clicked, so you can see your results. This uses a small image and redirected links in emails; you can turn tracking off per campaign.</li>
          <li>Billing status and subscription details from Razorpay. Card and UPI details stay with Razorpay.</li>
          <li>Basic technical data such as IP addresses, to prevent abuse and keep the service secure.</li>
          <li>Messages you send through our contact form, to reply to you.</li>
        </ul>

        <h2>Who we share it with</h2>
        <p>We do not sell personal data. We share it only with service providers that help us run MailVayu (hosting, database, payment processing by Razorpay, and email delivery through the providers you connect), under agreements that protect it, or when the law requires.</p>

        <h2>How long we keep it</h2>
        <p>While your account is open. After it is closed, we delete your data within 30 days, except billing records we must keep by law. People who unsubscribe stay on your unsubscribe list so they are never emailed again.</p>

        <h2>Security</h2>
        <p>Passwords are hashed, email credentials are encrypted, connections use HTTPS, and every request is limited to your own workspace. No system is perfectly secure; if a breach affects you, we will tell you and the authorities as the law requires.</p>

        <h2>Your rights</h2>
        <p>You can see and correct your data in the app, ask for a copy, ask us to delete it, and withdraw consent. Contacts in your lists who ask us about their data will be referred to you, since you control it. To make a request or raise a concern, write to {contact}. If you are not satisfied, you can complain to the Data Protection Board of India.</p>

        <h2>Cookies</h2>
        <p>We use one essential cookie to keep you logged in and a short-lived one during sign-in with Google or Microsoft. We don’t use advertising cookies.</p>

        <h2>Changes</h2>
        <p>We will post updates here and tell you about important changes by email.</p>
      </section>
    </>
  );
}
