import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { SiteNav } from "@/components/SiteNav";
import "./site.css";
import "./nav.css";

const footerGroups = [
  {
    title: "Product",
    links: [["Home", "/"], ["Features", "/features"], ["How it works", "/how-it-works"], ["Pricing", "/pricing"]],
  },
  {
    title: "Company",
    links: [["About us", "/about"], ["Contact", "/contact"], ["FAQ", "/faq"]],
  },
  {
    title: "Account",
    links: [["Log in", "/login"], ["Create account", "/register"], ["Forgot password", "/forgot-password"]],
  },
  {
    title: "Legal",
    links: [["Terms", "/terms"], ["Privacy", "/privacy"], ["Refunds", "/refund"]],
  },
] as const;

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site" id="site-top">
      <SiteNav />
      <main>{children}</main>
      <footer className="site-foot">
        <div className="wrap">
          <div className="foot-brand">
            <Link href="/"><Logo variant="on-dark" height={34} /></Link>
            <p>Send from multiple accounts and manage replies in one inbox.</p>
          </div>
          <nav aria-label="Footer">
            {footerGroups.map(({ title, links }) => (
              <div key={title}>
                <h2>{title}</h2>
                <ul>
                  {links.map(([label, href]) => (
                    <li key={href}>
                      <Link href={href}>
                        {label}
                        {href === "/register" && <Icon name="arrow" size={16} />}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <a className="foot-top" href="#site-top" aria-label="Back to top" title="Back to top">
            <Icon name="arrow" size={21} />
          </a>
          <div className="foot-credit">
            <p>© {new Date().getFullYear()} MailVayu. All rights reserved.</p>
            <p>
              Powered by{" "}
              <a href="https://uniqueweblayer.com" target="_blank" rel="noopener noreferrer">
                Unique Web Layer <Icon name="arrow" size={15} />
                <span className="sr"> (opens in a new tab)</span>
              </a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
