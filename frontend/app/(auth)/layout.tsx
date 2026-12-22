import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <main><Link href="/"><Logo height={38} /></Link>{children}
        {process.env.NODE_ENV === "development" && <p className="notice">Test mode: emails don’t reach real inboxes. Open them in the <a href="http://localhost:8025" target="_blank">test inbox</a>.</p>}
      </main>
      <aside aria-hidden="true"><p>Smarter email.<br /><span>Better reach.</span></p></aside>
    </div>
  );
}
