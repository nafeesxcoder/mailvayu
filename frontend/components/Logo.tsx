type Variant = "primary" | "on-dark" | "sidebar";

/** The horizontal MailVayu logo. Pick the variant by the background it sits on. */
export function Logo({ variant = "primary", height = 30 }: { variant?: Variant; height?: number }) {
  return <img className="brand-logo" src={`/brand/logo-${variant}.svg`} alt="MailVayu" width={Math.round(height * 16 / 3)} height={height} />;
}
