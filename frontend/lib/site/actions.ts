"use server";
import * as site from "@mailvanta/backend/site";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";

export type ContactState = site.Result & { values?: Record<string, string> };

export async function sendContact(_: ContactState, form: FormData): Promise<ContactState> {
  const values = Object.fromEntries(["name", "email", "company", "phone", "topic", "message", "website"].map((k) => [k, String(form.get(k) ?? "").slice(0, 5000)]));
  const ip = (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  try {
    const r = await site.submitContact(values, ip);
    return r.done ? r : { ...r, values };
  } catch (e) {
    unstable_rethrow(e);
    console.error("Contact form failed:", (e as { code?: string }).code ?? (e as Error).name);
    return { error: "Something went wrong on our side. Please email us instead.", values };
  }
}
