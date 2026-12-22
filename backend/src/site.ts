// The public website's contact form. Messages are stored for the admin panel, and optionally emailed to the owner.
import * as z from "zod";
import { allow } from "./auth/rate-limit.ts";
import { db } from "./db/index.ts";
import { contactMessages } from "./db/schema.ts";
import { appUrl, sendAccountMail } from "./mail.ts";

export type Result = { error?: string; done?: string; fields?: Record<string, string> };
export const TOPICS = { general: "General question", sales: "Plans and pricing", setup: "Help setting up", support: "Support for my account", partnership: "Partnership or agency" } as const;

const schema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80, "Use 80 characters or fewer"),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address")),
  company: z.string().trim().max(120, "Use 120 characters or fewer").catch(""),
  phone: z.string().trim().max(30, "Use 30 characters or fewer").regex(/^[+\d\s()-]*$/, "Use digits, spaces and + only").catch(""),
  topic: z.enum(Object.keys(TOPICS) as [keyof typeof TOPICS]).catch("general"),
  message: z.string().trim().min(10, "Tell us a little more (at least 10 characters)").max(5000, "Keep it under 5,000 characters"),
});

/** Saves a message from the website. `website` is a hidden field people never fill; bots usually do. */
export async function submitContact(input: Record<string, unknown>, ip: string): Promise<Result> {
  if (typeof input.website === "string" && input.website.trim()) return { done: "Thanks. We’ll reply within one working day." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { fields: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  if (!(await allow("registerIp", `contact:${ip}`))) return { error: "Too many messages from here. Please try again later, or email us." };
  await db.insert(contactMessages).values(parsed.data);
  const notify = process.env.SITE_NOTIFY_EMAIL;
  if (notify) {
    await sendAccountMail({
      to: notify, subject: `New message from ${parsed.data.name}`, button: "Open in admin", url: appUrl("/admin/messages"),
      text: `${TOPICS[parsed.data.topic]} from ${parsed.data.name} <${parsed.data.email}>${parsed.data.company ? `, ${parsed.data.company}` : ""}: ${parsed.data.message.slice(0, 500)}`,
      after: "Reply to them by email. Mark the message handled in the admin panel.",
    }).catch(() => {});
  }
  return { done: "Thanks. We’ll reply within one working day." };
}

/** Company details for the legal and contact pages, from the environment. */
export function company() {
  const e = process.env;
  return {
    legalName: e.SITE_LEGAL_NAME || "MailVanta",
    address: e.SITE_ADDRESS || "",
    email: e.SITE_SUPPORT_EMAIL || "",
    phone: e.SITE_PHONE || "",
    jurisdiction: e.SITE_JURISDICTION || "India",
    updated: e.SITE_POLICIES_UPDATED || "22 December 2026",
  };
}
