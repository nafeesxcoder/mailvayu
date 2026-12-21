import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function NotFound() {
  return (
    <main className="missing">
      <Logo />
      <h1>This page doesn’t exist</h1>
      <p>The link may be old or mistyped.</p>
      <Link className="btn" href="/">Go to the homepage</Link>
    </main>
  );
}
