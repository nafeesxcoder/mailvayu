"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { HeroStamp } from "./HeroStamp";
import { Icon } from "./Icon";
import { Logo } from "./Logo";

const links = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/features", label: "Features", icon: "dashboard" },
  { href: "/how-it-works", label: "How it works", icon: "campaign" },
  { href: "/pricing", label: "Pricing", icon: "billing" },
  { href: "/faq", label: "FAQ", icon: "help" },
] as const;

const company = [
  { href: "/about", label: "About us", icon: "team", art: "about", detail: "Why we built MailVayu" },
  { href: "/contact", label: "Contact", icon: "account", art: "contact", detail: "Talk to our team" },
] as const;

export function SiteNav() {
  const path = usePathname();
  const [panel, setPanel] = useState<"menu" | "company" | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [inHow, setInHow] = useState(false);
  const header = useRef<HTMLElement>(null);
  const burger = useRef<HTMLButtonElement>(null);
  const companyButton = useRef<HTMLButtonElement>(null);
  const close = () => setPanel(null);

  useEffect(() => {
    setPanel(null);
    const update = () => {
      setScrolled(window.scrollY > 8);
      const section = path === "/" && document.getElementById("how")?.getBoundingClientRect();
      const marker = Math.min(window.innerHeight * .45, 260);
      setInHow(!!section && section.top <= marker && section.bottom > marker);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [path]);

  useEffect(() => {
    if (!panel) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) close();
    };
    const desktop = window.matchMedia("(min-width: 961px)");
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    desktop.addEventListener("change", close);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      desktop.removeEventListener("change", close);
    };
  }, [panel]);

  // On the home page, "How it works" also lights up while its short version is on screen.
  const active = path === "/" && inHow ? "/how-it-works#home" : path;
  const current = (href: string) => active === href ? "page" : href === "/how-it-works" && active === "/how-it-works#home" ? "location" : undefined;

  return (
    <div className="nav-dock">
      <header
        ref={header}
        className={`site-nav${scrolled ? " is-scrolled" : ""}`}
        onKeyDown={(event) => {
          if (panel && event.key === "Escape") {
            (panel === "menu" ? burger : companyButton).current?.focus();
            close();
          }
        }}
      >
        <Link href="/" className="nav-logo" onClick={close}><Logo height={31} /></Link>
        <nav className="nav-links" aria-label="Main">
          {links.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={current(href)} onClick={close}>{label}</Link>
          ))}
          <div className="nav-company" onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
          }}>
            <button
              ref={companyButton}
              type="button"
              className={company.some(({ href }) => href === path) ? "is-current" : undefined}
              aria-controls="company-links"
              aria-expanded={panel === "company"}
              onClick={() => setPanel(panel === "company" ? null : "company")}
            >
              Company <Icon name="back" size={15} />
            </button>
            <div className="company-links" id="company-links" hidden={panel !== "company"}>
              {panel === "company" && company.map(({ href, label, art, detail }) => (
                <Link key={href} href={href} aria-current={current(href)} onClick={close}>
                  <HeroStamp art={art} sizes="70px" />
                  <span>{label}<small>{detail}</small></span>
                  <Icon name="arrow" size={17} />
                </Link>
              ))}
            </div>
          </div>
        </nav>
        <div className="nav-actions">
          <Link href="/login" className="nav-login" onClick={close}>Log in</Link>
          <Link href="/register" className="btn nav-cta" onClick={close}>
            Get started
            <svg data-icon="sent" width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M2 10 22 2 14 22 10 14 22 2 8.7 12.7 2 10Z" />
              <path d="m10 14-1 5 3-2Z" opacity=".65" />
            </svg>
          </Link>
          <button
            ref={burger}
            type="button"
            className="nav-burger"
            aria-expanded={panel === "menu"}
            aria-controls="site-menu"
            aria-label={panel === "menu" ? "Close menu" : "Open menu"}
            onClick={() => setPanel(panel === "menu" ? null : "menu")}
          >
            <Icon name={panel === "menu" ? "close" : "menu"} size={22} />
          </button>
        </div>
        <nav id="site-menu" className="nav-sheet" aria-label="Menu" hidden={panel !== "menu"}>
          {[...links, ...company].map(({ href, label, icon }) => (
            <Link key={href} href={href} aria-current={current(href)} onClick={close}>
              <Icon name={icon} size={19} />{label}<Icon name="arrow" size={17} />
            </Link>
          ))}
          <Link className="nav-sheet-login" href="/login" onClick={close}>Log in <Icon name="arrow" size={17} /></Link>
        </nav>
      </header>
    </div>
  );
}
