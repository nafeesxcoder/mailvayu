import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

// Public pages are open to search engines; the signed-in app, the owner console and private links are not.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin", "/dashboard", "/inbox", "/mail/", "/sent", "/campaigns", "/contacts", "/accounts", "/settings", "/billing", "/team", "/support", "/invite", "/u/", "/reset-password", "/verify-email"],
    }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
