import type { ReactNode } from "react";
import { HeroStamp, type StampArt } from "@/components/HeroStamp";
import "./pages.css";

type HeroProps = {
  art: StampArt;
  label: string;
  title: ReactNode;
  children: ReactNode;
};

export function PageHero({ art, label, title, children }: HeroProps) {
  return (
    <header className="page-hero" data-art={art}>
      <div className="wrap">
        <div>
          <p className="kicker">{label}</p>
          <h1>{title}</h1>
          <p className="page-intro">{children}</p>
        </div>
        <div className="postcard" aria-hidden="true">
          <HeroStamp art={art} sizes="(max-width: 740px) 62vw, (max-width: 1380px) 33vw, 440px" />
        </div>
      </div>
    </header>
  );
}
