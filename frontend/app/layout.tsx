import type { Metadata, Viewport } from "next";
import { BackToTop } from "@/components/BackToTop";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://mailvayu.com"),
  title: { default: "MailVayu: Send email campaigns from multiple Gmail and Outlook IDs", template: "%s | MailVayu" },
  description: "MailVayu is cold email and email campaign software. Send one campaign from hundreds of Gmail and Outlook email IDs with a daily limit for each, paced sending and one inbox for every reply. Try 7 days for ₹1.",
  applicationName: "MailVayu",
  keywords: ["cold email software", "bulk email sender", "email campaign software", "send emails from multiple Gmail accounts", "Gmail bulk email", "cold outreach tool", "email outreach software India", "B2B lead generation email", "unified inbox for replies", "MailVayu"],
  authors: [{ name: "MailVayu" }],
  creator: "MailVayu",
  publisher: "MailVayu",
  category: "Business software",
  openGraph: {
    type: "website",
    siteName: "MailVayu",
    locale: "en_IN",
    title: "MailVayu: Send email campaigns from multiple Gmail and Outlook IDs",
    description: "Send one campaign from hundreds of email IDs, with daily limits per ID and one inbox for every reply. Try 7 days for ₹1.",
  },
  twitter: {
    card: "summary_large_image",
    title: "MailVayu: Send email campaigns from multiple Gmail and Outlook IDs",
    description: "Send one campaign from hundreds of email IDs, with daily limits per ID and one inbox for every reply.",
  },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 } },
  formatDetection: { telephone: false },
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
