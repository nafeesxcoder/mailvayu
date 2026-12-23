"use client";
import { HeroStamp } from "@/components/HeroStamp";
import { Logo } from "@/components/Logo";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="missing">
      <Logo />
      <HeroStamp art="faq" sizes="240px" />
      <h1>This page didn’t load</h1>
      <p>Something went wrong on our side. Your data is safe.</p>
      <button className="btn" onClick={() => retry()}>Try again</button>
    </main>
  );
}
