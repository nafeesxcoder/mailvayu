import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@mailvanta/backend"], // the backend is TypeScript source, not a built package
  poweredByHeader: false,
  // Attachments go up to 15 MB and CSV imports up to 5 MB; the rest is room for the form around the files.
  // The proxy keeps a copy of each request body, so its limit has to be as large.
  experimental: { serverActions: { bodySizeLimit: "17mb" }, proxyClientMaxBodySize: "17mb" },
  devIndicators: false,
  // Contacts aren't kept any more: people are pasted into each email. Old links open Write new email; the
  // unsubscribe list (/contacts/suppressed) stays, opened from Settings.
  redirects: async () => ["/contacts", "/contacts/new", "/contacts/import", "/contacts/lists", "/contacts/:id((?!suppressed$)[^/]+)"]
    .map((source) => ({ source, destination: "/campaigns/new", permanent: false })),
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ],
  }],
};

export default config;
