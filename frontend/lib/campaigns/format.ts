import type { CampaignRow } from "@/components/ui";

export const campaignStatusLabel = { draft: "Draft", scheduled: "Scheduled", sending: "Sending", paused: "Paused", completed: "Sent", cancelled: "Cancelled" } as const;

const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: process.env.SEND_TIMEZONE || "Asia/Kolkata" });

type Listed = {
  id: string; name: string; status: keyof typeof campaignStatusLabel; listName: string | null; scheduledAt: Date | null; startedAt: Date | null;
  completedAt: Date | null; updatedAt: Date; sent: number; opened: number; clicked: number;
};

export function toRow(c: Listed): CampaignRow {
  const when = c.status === "scheduled" && c.scheduledAt ? short.format(c.scheduledAt)
    : c.completedAt ? short.format(c.completedAt) : c.startedAt ? short.format(c.startedAt) : `Edited ${short.format(c.updatedAt)}`;
  return { id: c.id, name: c.name, list: c.listName ?? "No list", status: campaignStatusLabel[c.status], sent: c.sent, opened: c.opened, clicked: c.clicked, when };
}
