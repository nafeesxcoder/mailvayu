import type { Metadata, Viewport } from "next";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "MailVanta: smarter email campaigns", template: "%s | MailVanta" },
  description: "Smarter Email Campaigns. Better Business Reach. Plan, send and measure email campaigns from one place.",
  applicationName: "MailVanta",
};
export const viewport: Viewport = { themeColor: "#172554" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
