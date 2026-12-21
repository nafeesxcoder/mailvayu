type Variant = "primary" | "on-dark" | "sidebar";

/** The horizontal MailVanta logo. Pick the variant by the background it sits on. */
export function Logo({ variant = "primary", height = 34 }: { variant?: Variant; height?: number }) {
  return <img src={`/brand/logo-${variant}.svg`} alt="MailVanta" style={{ height, width: "auto", display: "block" }} />;
}
