import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@mailvanta/backend"], // the backend is TypeScript source, not a built package
  poweredByHeader: false,
  devIndicators: { position: "bottom-right" }, // keeps it off the Log out button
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
