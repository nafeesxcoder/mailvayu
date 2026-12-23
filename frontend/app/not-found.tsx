import Link from "next/link";
import { HeroStamp } from "@/components/HeroStamp";
import { Logo } from "@/components/Logo";

export default function NotFound() {
  return (
    <main className="missing">
      <Logo />
      <HeroStamp art="faq" sizes="240px" />
      <h1>This page doesn’t exist</h1>
      <p>The link may be old or mistyped.</p>
      <Link className="btn" href="/">Go to the homepage</Link>
    </main>
  );
}
