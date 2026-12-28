import type { CampaignRow } from "@/components/ui";

export const campaignStatusLabel = { draft: "Draft", scheduled: "Scheduled", sending: "Sending", paused: "Paused", completed: "Sent", cancelled: "Cancelled" } as const;

const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: process.env.SEND_TIMEZONE || "Asia/Kolkata" });

type Listed = {
  id: string; name: string; status: keyof typeof campaignStatusLabel; listName: string | null; pasted?: boolean; scheduledAt: Date | null; startedAt: Date | null;
  completedAt: Date | null; updatedAt: Date; sent: number; opened: number; clicked: number;
  trackOpens?: boolean; trackClicks?: boolean; buttonUrl?: string;
};

export function toRow(c: Listed): CampaignRow {
  const when = c.status === "scheduled" && c.scheduledAt ? short.format(c.scheduledAt)
    : c.completedAt ? short.format(c.completedAt) : c.startedAt ? short.format(c.startedAt) : `Edited ${short.format(c.updatedAt)}`;
  // Opens and clicks only count when the campaign tracked them; otherwise the table says "Off", not 0%.
  const opened = c.trackOpens === false ? null : c.opened;
  const clicked = c.trackClicks === false || c.buttonUrl === "" ? null : c.clicked;
  // Drafts and scheduled campaigns can be edited; finished ones can be sent again as a copy.
  const next = c.status === "draft" || c.status === "scheduled" ? "edit" as const : c.status === "completed" || c.status === "cancelled" ? "again" as const : undefined;
  return { id: c.id, name: c.name, list: c.pasted ? "Pasted email addresses" : c.listName ?? "No one added yet", status: campaignStatusLabel[c.status], sent: c.sent, opened, clicked, when, next };
}
