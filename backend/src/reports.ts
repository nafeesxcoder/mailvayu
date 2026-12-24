import { sql } from "drizzle-orm";
import { db } from "./db/index.ts";

export type SendDay = {
  day: string;
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
  unsubscribed: number;
  /** Of `sent`, the emails whose campaign tracked opens, and clicks: opens and clicks only count among these. */
  opensTracked: number;
  clicksTracked: number;
};

export async function dashboard(workspaceId: string) {
  const zone = process.env.SEND_TIMEZONE || "Asia/Kolkata";
  // Attribute engagement to the original send day, just like each campaign's report.
  // Use local calendar boundaries so the seven-day view is a slice of the same data.
  const [daily, overview] = await Promise.all([
    db.execute<SendDay>(sql`
      with calendar as (select (now() at time zone ${zone})::date as today),
      counts as (
        select (r.sent_at at time zone ${zone})::date as sent_day,
          count(*)::int as sent, count(r.opened_at)::int as opened, count(r.clicked_at)::int as clicked,
          count(r.replied_at)::int as replied, count(r.bounced_at)::int as bounced,
          count(r.unsubscribed_at)::int as unsubscribed,
          (count(*) filter (where c.track_opens))::int as opens_tracked,
          (count(*) filter (where c.track_clicks and c.button_url <> ''))::int as clicks_tracked
        from campaign_recipients r join campaigns c on c.id = r.campaign_id cross join calendar
        where r.workspace_id = ${workspaceId}
          and r.sent_at >= ((today - 29)::timestamp at time zone ${zone})
          and r.sent_at <= now()
        group by 1
      )
      select to_char(today - n, 'FMDD Mon') as day,
        coalesce(sent, 0) as sent, coalesce(opened, 0) as opened, coalesce(clicked, 0) as clicked,
        coalesce(replied, 0) as replied, coalesce(bounced, 0) as bounced, coalesce(unsubscribed, 0) as unsubscribed,
        coalesce(opens_tracked, 0) as "opensTracked", coalesce(clicks_tracked, 0) as "clicksTracked"
      from calendar cross join generate_series(29, 0, -1) as days(n)
      left join counts on sent_day = today - n
      order by n desc`),
    db.execute<{ scheduled: number; address: boolean; audience: boolean }>(sql`
      select (select count(*)::int from campaigns where workspace_id = w.id and status = 'scheduled') as scheduled,
        trim(w.postal_address) <> '' as address,
        exists (
          select 1 from list_members m join contacts c on c.id = m.contact_id and c.workspace_id = m.workspace_id
          where m.workspace_id = w.id
            and not exists (select 1 from suppressions s where s.workspace_id = w.id and s.email = c.email)
        ) as audience
      from workspaces w where w.id = ${workspaceId}`),
  ]);
  return { days: daily.rows, ...overview.rows[0] };
}
