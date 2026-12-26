import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

const pages: [string, number, MetadataRoute.Sitemap[number]["changeFrequency"]][] = [
  ["", 1, "weekly"],
  ["/pricing", 0.9, "weekly"],
  ["/features", 0.9, "monthly"],
  ["/how-it-works", 0.8, "monthly"],
  ["/faq", 0.7, "monthly"],
  ["/about", 0.6, "monthly"],
  ["/contact", 0.6, "yearly"],
  ["/register", 0.6, "yearly"],
  ["/login", 0.4, "yearly"],
  ["/terms", 0.3, "yearly"],
  ["/privacy", 0.3, "yearly"],
  ["/refund", 0.3, "yearly"],
];

export default function sitemap(): MetadataRoute.Sitemap {
  return pages.map(([path, priority, changeFrequency]) => ({ url: `${SITE_URL}${path}`, changeFrequency, priority }));
}
