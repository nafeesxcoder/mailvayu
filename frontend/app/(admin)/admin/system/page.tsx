import { systemPage } from "@mailvanta/backend/admin";
import { AutoRefresh } from "@/components/AutoRefresh";
import { dateTime } from "@/components/admin/AdminNav";
import { ConfirmButton } from "@/components/contacts/forms";
import { Done } from "@/components/contacts/ContactsNav";
import { Badge, num, PageHead, Stats } from "@/components/ui";
import { cleanUpNow, pauseSending, saveSystem } from "@/lib/admin/actions";
import { adminTitle } from "@/lib/admin/title";
import { requirePlatformAdmin } from "@/lib/auth/session";
import "./system.css";

export const generateMetadata = () => adminTitle("System · Admin");
const back = "/admin/system";

const size = (bytes: number) => (bytes < 1024 ** 2 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(2)} GB`);
const ago = (d: Date | string | null) => {
  if (!d) return "never";
  const s = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  return s < 60 ? `${s} sec ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} hours ago` : dateTime(d);
};

/** A number field with its unit, for the settings form. */
function Field({ name, label, value, unit, min, max, hint }: { name: string; label: string; value: number; unit: string; min: number; max: number; hint: string }) {
  return (
    <label>{label}
      <span className="unit-input"><input name={name} type="number" inputMode="numeric" min={min} max={max} defaultValue={value} required /><span>{unit}</span></span>
      <small>{hint}</small>
    </label>
  );
}

/**
 * How the whole platform is running, and the controls for it: a switch that stops all sending, how fast workers
 * send and read inboxes, the most people per email, and how long old data is kept. Refreshes itself every 20 seconds.
 */
export default async function SystemPage({ searchParams }: PageProps<"/admin/system">) {
  const user = await requirePlatformAdmin();
  const [{ settings: s, health: h }, { done }] = await Promise.all([systemPage(user), searchParams]);
  const live = h.workers.filter((w) => w.alive);
  // At the current gap each email ID sends at most this many an hour; lanes are how many IDs one worker serves at once.
  const perHour = s.sendGapSeconds ? Math.floor(3600 / s.sendGapSeconds) : null;
  const waitMinutes = h.queue.oldest ? Math.round((Date.now() - new Date(h.queue.oldest).getTime()) / 60000) : 0;
  return (
    <>
      <AutoRefresh seconds={20} />
      <PageHead title="System" text="How sending is running across every workspace, and the settings that control it."
        action={<form action={pauseSending}>
          <input type="hidden" name="back" value={back} /><input type="hidden" name="paused" value={s.sendingPaused ? "false" : "true"} />
          {s.sendingPaused
            ? <button className="btn">Resume all sending</button>
            : <ConfirmButton className="btn outline danger" message="Stop every email going out, in every workspace? Queued emails wait until you resume.">Pause all sending</ConfirmButton>}
        </form>} />
      <Done text={done} />
      {s.sendingPaused && <p className="notice bad" role="status">All sending is paused. Nothing goes out from any workspace until you resume.</p>}
      {!s.oncePerDay && <p className="notice" role="status">Testing mode: “One email a day per person” is off, so the same address can get any number of emails a day. Turn it back on in Settings below before real customers send.</p>}
      {!live.length && <p className="notice bad" role="status">No worker is running, so nothing is being sent and no inbox is read. Start the worker on the server (docker compose up -d worker).</p>}
      {waitMinutes > 30 && <p className="notice bad" role="status">Emails that are due have been waiting {waitMinutes} minutes. Add workers, raise “Emails at once”, or check that email IDs are working.</p>}

      <Stats items={[
        ["Sent in the last hour", num(h.speed.last_hour), "sent"],
        ["Sent today", num(h.speed.today), "campaign"],
        ["Waiting to send", num(h.queue.waiting), "clock"],
        ["Bounced today", num(h.speed.bounced_today), "spam"],
      ]} />

      <div className="cols system-cols">
        <section className="panel">
          <h2>Workers</h2>
          <p className="fine">Each worker sends up to {s.sendLanes} emails at once{perHour !== null && <>, and each email ID up to {num(perHour)} an hour</>}. Run more workers to send more: <code>docker compose up -d --scale worker=3</code></p>
          {h.workers.length ? <ul className="system-list">{h.workers.map((w) => (
            <li key={w.name}><span>{w.name}</span><Badge>{w.alive ? "Running" : "Stopped"}</Badge><small>{ago(w.at)}</small></li>
          ))}</ul> : <p>No worker has run yet.</p>}
        </section>
        <section className="panel">
          <h2>Queue and email IDs</h2>
          <ul className="system-list">
            <li><span>Due now</span><b>{num(h.queue.due)}</b><small>{h.queue.oldest ? `oldest waiting since ${ago(h.queue.oldest).replace(" ago", "")}` : "none waiting"}</small></li>
            <li><span>Sending this moment</span><b>{num(h.queue.sending)}</b></li>
            <li><span>Failed today</span><b>{num(h.speed.failed_today)}</b></li>
            <li><span>Email IDs working</span><b>{num(h.ids.active ?? 0)}</b></li>
            <li><span>Email IDs that need fixing</span><b>{num(h.ids.error ?? 0)}</b></li>
            <li><span>Email IDs paused</span><b>{num(h.ids.paused ?? 0)}</b></li>
          </ul>
        </section>
        <section className="panel">
          <h2>Inbox reading</h2>
          <ul className="system-list">
            <li><span>Email IDs with an inbox</span><b>{num(h.inbox.with_inbox)}</b></li>
            <li><span>Not read in 15 minutes</span><b>{num(h.inbox.behind)}</b><small>{h.inbox.behind ? "raise “Inboxes at once” or add workers" : "all up to date"}</small></li>
            <li><span>Longest wait</span><b>{ago(h.inbox.oldest)}</b></li>
          </ul>
        </section>
        <section className="panel">
          <h2>Storage</h2>
          <p className="fine">Database: <b>{size(h.databaseBytes)}</b></p>
          <ul className="system-list">{h.tables.map((t) => <li key={t.name}><span>{t.name.replace(/_/g, " ")}</span><b>{size(t.bytes)}</b><small>{num(t.rows)} rows</small></li>)}</ul>
          <form action={cleanUpNow}><input type="hidden" name="back" value={back} />
            <ConfirmButton className="btn outline small" message={`Delete inbox mail older than ${s.keepInboxDays} days, tracking events older than ${s.keepEventsDays} days and expired records now? This also runs by itself every hour.`}>Clean up now</ConfirmButton>
          </form>
        </section>
      </div>

      <section className="panel">
        <h2>Settings</h2>
        <p className="fine">Workers on every server use new settings within 15 seconds. Every change is written to the audit log.</p>
        <form action={saveSystem} className="form system-form">
          <input type="hidden" name="back" value={back} />
          {/* Kept as they are: the buttons at the top change these. */}
          {s.sendingPaused && <input type="hidden" name="sendingPaused" value="on" />}
          <fieldset><legend>Sending</legend>
            <div className="trio">
              <Field name="sendLanes" label="Emails at once (per worker)" value={s.sendLanes} unit="emails" min={1} max={50} hint="Each from a different email ID. More is faster but uses more of the server." />
              <Field name="sendGapSeconds" label="Gap between emails" value={s.sendGapSeconds} unit="seconds" min={0} max={600} hint="How long each email ID waits before its next email. 20 or more looks like a person." />
              <Field name="maxPaste" label="People per email" value={s.maxPaste} unit="people" min={1} max={1000} hint="The most addresses someone can paste into one email." />
            </div>
            <label className="check system-check"><input type="checkbox" name="oncePerDay" defaultChecked={s.oncePerDay} />One email a day per person<small>Someone emailed today is skipped until tomorrow. Turn off only for testing: then the same address can get any number of emails a day.</small></label>
          </fieldset>
          <fieldset><legend>Reading inboxes</legend>
            <div className="trio">
              <Field name="inboxEveryMinutes" label="Read each inbox every" value={s.inboxEveryMinutes} unit="minutes" min={1} max={120} hint="How soon replies and bounces show up." />
              <Field name="inboxLanes" label="Inboxes at once (per worker)" value={s.inboxLanes} unit="inboxes" min={1} max={50} hint="Raise this when many inboxes fall behind." />
              <label className="check system-check"><input type="checkbox" name="inboxPaused" defaultChecked={s.inboxPaused} />Pause reading inboxes<small>Sending carries on. Replies and bounces wait.</small></label>
            </div>
          </fieldset>
          <fieldset><legend>Keeping data</legend>
            <div className="pair">
              <Field name="keepInboxDays" label="Keep inbox mail for" value={s.keepInboxDays} unit="days" min={7} max={3650} hint="Older mail is deleted from MailVayu. It stays in the person’s own Gmail." />
              <Field name="keepEventsDays" label="Keep open and click events for" value={s.keepEventsDays} unit="days" min={30} max={3650} hint="Sent, reply and bounce totals are kept either way." />
            </div>
          </fieldset>
          <div className="row"><button className="btn">Save settings</button></div>
        </form>
      </section>
    </>
  );
}
