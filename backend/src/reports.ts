// Numbers for the dashboard, from the workspace's own sends.
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "./db/index.ts";
import { campaignRecipients, campaigns } from "./db/schema.ts";

const TZ = () => process.env.SEND_TIMEZONE || "Asia/Kolkata";

export async function dashboard(workspaceId: string) {
  const since = sql`now() - interval '30 days'`;
  const [[totals], days, [{ scheduled }]] = await Promise.all([
    db.select({
      sent: sql<number>`count(*)::int`,
      opened: sql<number>`count(${campaignRecipients.openedAt})::int`,
      clicked: sql<number>`count(${campaignRecipients.clickedAt})::int`,
      replied: sql<number>`count(${campaignRecipients.repliedAt})::int`,
      bounced: sql<number>`count(${campaignRecipients.bouncedAt})::int`,
      unsubscribed: sql<number>`count(${campaignRecipients.unsubscribedAt})::int`,
    }).from(campaignRecipients)
      .where(and(eq(campaignRecipients.workspaceId, workspaceId), gte(campaignRecipients.sentAt, since))),
    // Last 7 days including today, with empty days filled in.
    db.execute<{ day: string; sent: number }>(sql`
      select to_char(d, 'Dy') as day, count(r.id)::int as sent
      from generate_series((now() at time zone ${TZ()})::date - 6, (now() at time zone ${TZ()})::date, interval '1 day') d
      left join campaign_recipients r on r.workspace_id = ${workspaceId} and r.sent_at is not null
        and (r.sent_at at time zone ${TZ()})::date = d::date
      group by d order by d`),
    db.select({ scheduled: sql<number>`count(*)::int` }).from(campaigns).where(and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.status, "scheduled"))),
  ]);
  return { totals, week: days.rows, scheduled };
}
