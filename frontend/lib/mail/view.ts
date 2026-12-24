// Shared bits for the mailbox pages: links, icons, the actions each folder offers, dates and the email HTML frame.
import type { MailAction, View, ViewRole } from "@mailvanta/backend/mailbox";
import type { IconName } from "@/components/Icon";

export const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/**
 * A mailbox link; the first page is left out so links stay short. With no view the mailbox opens where Gmail does
 * (the Primary tab), so the whole inbox is always named (v=inbox). `fresh` asks the mail server again instead of
 * showing a page kept from a moment ago: the Refresh button.
 */
export function mailUrl(account: string, params: { v?: string; p?: number; q?: string; done?: string; compose?: boolean; fresh?: boolean } = {}) {
  const p = new URLSearchParams();
  if (params.v) p.set("v", params.v);
  if (params.p && params.p > 1) p.set("p", String(params.p));
  if (params.q) p.set("q", params.q);
  if (params.done) p.set("done", params.done);
  if (params.compose) p.set("compose", "1");
  if (params.fresh) p.set("fresh", "1");
  return `/mail/${account}${p.size ? `?${p}` : ""}`;
}

export function messageUrl(account: string, uid: number | string, params: { v?: string; images?: boolean } = {}) {
  const p = new URLSearchParams();
  if (params.v) p.set("v", params.v);
  if (params.images) p.set("images", "1");
  return `/mail/${account}/${uid}${p.size ? `?${p}` : ""}`;
}

const tabIcons: Record<string, IconName> = { primary: "inbox", promotions: "label", social: "team", updates: "refresh", forums: "forum" };
const roleIcons: Record<ViewRole, IconName> = {
  inbox: "inbox", starred: "star", snoozed: "clock", important: "important", sent: "sent", drafts: "write",
  all: "mailbox", archive: "archive", spam: "spam", trash: "trash", folder: "label",
};
export const viewIcon = (v: Pick<View, "id" | "role">): IconName => tabIcons[v.id] ?? roleIcons[v.role];

export type Tool = [action: MailAction, label: string, icon: IconName];

/** The buttons shown above a folder's messages (and on one message), matching what that folder allows. */
export function toolsFor(role: ViewRole): Tool[] {
  const reading: Tool[] = [["read", "Mark read", "check"], ["unread", "Mark unread", "eye"]];
  const remove: Tool = ["trash", "Delete", "trash"];
  switch (role) {
    case "inbox": return [["archive", "Archive", "archive"], ["spam", "Report spam", "spam"], remove, ...reading, ["star", "Star", "star"]];
    case "spam": return [["notspam", "Not spam", "inbox"], ["delete", "Delete forever", "trash"], ...reading];
    case "trash": return [["inbox", "Move to inbox", "inbox"], ["delete", "Delete forever", "trash"]];
    case "drafts": return [remove];
    case "archive":
    case "folder": return [["inbox", "Move to inbox", "inbox"], ["spam", "Report spam", "spam"], remove, ...reading, ["star", "Star", "star"]];
    case "starred": return [["unstar", "Remove star", "star"], remove, ...reading];
    default: return [remove, ...reading, ["star", "Star", "star"]];
  }
}

const zone = process.env.SEND_TIMEZONE || "Asia/Kolkata";

/** Gmail-style: the time for today, the day for this year, the full date before that. */
export function when(d: Date) {
  const now = new Date();
  const day = (x: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, dateStyle: "short" }).format(x);
  if (day(d) === day(now)) return new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(d);
  const year = (x: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric" }).format(x);
  return new Intl.DateTimeFormat("en-GB", year(d) === year(now) ? { timeZone: zone, day: "numeric", month: "short" } : { timeZone: zone, dateStyle: "medium" }).format(d);
}
export const fullDate = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, dateStyle: "full", timeStyle: "short" }).format(d);

/**
 * Received HTML is shown in a sandbox: no scripts, no forms. Pictures from other sites stay blocked until the reader
 * asks for them, because loading them tells the sender the email was opened.
 */
export function htmlDoc(html: string, images: boolean) {
  const img = images ? "data: https: http:" : "data:";
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${img}; style-src 'unsafe-inline'; font-src data:"><base target="_blank"><style>body{font:15px/1.6 system-ui,sans-serif;color:#0f172a;margin:0;padding:4px;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style>${html}`;
}

export const sizeText = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
