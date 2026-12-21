import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <main><Link href="/"><Logo /></Link>{children}</main>
      <aside><p>Smarter Email Campaigns.<br />Better Business Reach.</p></aside>
    </div>
  );
}
