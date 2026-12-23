import Image from "next/image";

export type StampArt = "features" | "pricing" | "faq" | "about" | "contact" | "terms" | "privacy" | "refund" | "people";

export function HeroStamp({ art, sizes = "110px" }: { art: StampArt; sizes?: string }) {
  return (
    <Image
      className="mail-stamp"
      src={`/brand/heroes/${art}.webp`}
      alt=""
      width={1774}
      height={887}
      sizes={sizes}
      loading="eager"
    />
  );
}
