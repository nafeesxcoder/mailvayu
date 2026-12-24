import type { Metadata, Viewport } from "next";
import { BackToTop } from "@/components/BackToTop";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://mailvayu.com"),
  title: { default: "MailVayu: smarter email campaigns", template: "%s | MailVayu" },
  description: "Smarter Email Campaigns. Better Business Reach. Plan, send and measure email campaigns from one place.",
  applicationName: "MailVayu",
};
export const viewport: Viewport = { themeColor: "#0A1D45" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <BackToTop />
      </body>
    </html>
  );
}
