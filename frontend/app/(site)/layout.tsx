import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import "./site.css";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site">
      <header className="site-head wrap">
        <Link href="/"><Logo height={38} /></Link>
        <nav aria-label="Main">
          <Link href="/features">Features</Link>
          <Link href="/#how">How it works</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/faq">FAQ</Link>
        </nav>
        <div className="site-actions">
          <Link href="/login">Log in</Link>
          <Link href="/register" className="btn">Get started <Icon name="arrow" size={17} /></Link>
        </div>
      </header>
      <main>{children}</main>
      <footer className="site-foot">
        <div className="wrap">
          <Link href="/"><Logo height={32} /></Link>
          <nav aria-label="Footer">
            <Link href="/#product">Product</Link>
            <Link href="/#how">How it works</Link>
            <Link href="/pricing">Pricing</Link>
            <Link href="/features">Features</Link>
            <Link href="/faq">FAQ</Link>
            <Link href="/about">About</Link>
            <Link href="/contact">Contact</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/refund">Refunds</Link>
            <Link href="/login">Log in</Link>
            <Link href="/register">Create account</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
