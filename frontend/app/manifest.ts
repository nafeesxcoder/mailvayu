import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MailVayu",
    short_name: "MailVayu",
    start_url: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#0A1D45",
    icons: [
      { src: "/brand/icon-app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
