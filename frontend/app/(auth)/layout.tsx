import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import "./auth.css";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <main>
        <header className="auth-brand">
          <Link href="/"><Logo height={36} /></Link>
          <Link href="/" className="auth-back"><Icon name="back" size={16} />Back to website</Link>
        </header>
        {children}
        <footer className="auth-foot">
          <span>© {new Date().getFullYear()} MailVayu</span>
          <nav aria-label="Legal"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/contact">Help</Link></nav>
        </footer>
      </main>
      <aside aria-hidden="true"><p>Smarter email.<br /><span>Better reach.</span></p></aside>
    </div>
  );
}
