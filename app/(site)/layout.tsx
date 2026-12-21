import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="site-head wrap">
        <Link href="/"><Logo /></Link>
        <nav aria-label="Main">
          <Link href="/#product" className="hide-s">Product</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/login" className="hide-s">Log in</Link>
          <Link href="/register" className="btn small">Start free</Link>
        </nav>
      </header>
      <main>{children}</main>
      <footer className="site-foot">
        <div className="wrap">
          <div><Logo variant="on-dark" /><p>Smarter Email Campaigns.<br />Better Business Reach.</p></div>
          <nav aria-label="Footer"><Link href="/#product">Product</Link><Link href="/pricing">Pricing</Link><Link href="/login">Log in</Link><Link href="/register">Create account</Link></nav>
        </div>
      </footer>
    </>
  );
}
