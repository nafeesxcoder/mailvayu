import type { Metadata } from "next";
import { unsubscribe, unsubscribeInfo } from "@mailvanta/backend/campaigns";
import { redirect } from "next/navigation";
import { HeroStamp } from "@/components/HeroStamp";
import { Logo } from "@/components/Logo";

export const metadata: Metadata = { title: "Unsubscribe", referrer: "no-referrer", robots: { index: false } };

/** The page behind "Unsubscribe" in every campaign email. No login: the link itself is the proof. */
export default async function Unsubscribe({ params, searchParams }: PageProps<"/u/[token]">) {
  const [{ token }, { done }] = await Promise.all([params, searchParams]);
  const info = await unsubscribeInfo(token);

  async function confirm() {
    "use server";
    await unsubscribe(token);
    redirect(`/u/${encodeURIComponent(token)}?done=1`);
  }

  return (
    <main className="missing">
      <Logo />
      <HeroStamp art="contact" sizes="240px" />
      {!info ? <>
        <h1>This link doesn’t work</h1>
        <p>It may be incomplete. Try copying the whole link from the email.</p>
      </> : info.done || done ? <>
        <h1>You’re unsubscribed</h1>
        <p>{info.email} won’t get any more emails from {info.sender}.</p>
      </> : <>
        <h1>Unsubscribe from {info.sender}?</h1>
        <p>{info.email} will stop getting their emails.</p>
        <form action={confirm}><button className="btn">Unsubscribe</button></form>
      </>}
    </main>
  );
}
