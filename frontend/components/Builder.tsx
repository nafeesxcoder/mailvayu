"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { attachCampaignFiles, launchCampaign, removeCampaignFile, saveCampaign, type ActionState } from "@/lib/campaigns/actions";
import { PageHead } from "./ui";
import { Icon } from "./Icon";
import "./composer.css";
import "./mail/attach.css";

export type Draft = {
  name: string; listId: string; accountIds: string[]; subject: string; heading: string; body: string;
  buttonText: string; buttonUrl: string; trackOpens: boolean; trackClicks: boolean;
};
type FileInfo = { id: string; filename: string; contentType: string; size: number };
type Props = {
  id: string | null;
  initial: Draft | null;
  status: "draft" | "scheduled";
  scheduledAt?: string | null;
  /** used: emails this ID has sent (or is sending) today, out of its daily limit. */
  senders: { id: string; email: string; dailyLimit: number; used: number; problem: string | null }[];
  /** fresh: people on the list who have never been emailed, so the next campaign can go to them. */
  lists: { id: string; name: string; size: number; fresh: number }[];
  files?: FileInfo[];
  postalAddress: string;
  /** Buttons for the page header, such as a scheduled campaign's "Move back to draft". */
  actions?: ReactNode;
};

const MAX_FILES = 10;
const MAX_TOTAL = 15 * 1024 * 1024;
const size = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
const num = (n: number) => n.toLocaleString("en-US");
type Sender = Props["senders"][number];
const left = (s: Sender) => Math.max(0, s.dailyLimit - s.used);

/**
 * Writing a campaign on one screen, like Gmail's compose: which email IDs it goes from, which list it goes to,
 * the subject, the message and attachments. Send now or schedule it.
 */
export function Builder({ id, initial, status, scheduledAt, senders, lists, files: savedFiles = [], postalAddress, actions }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(initial ?? {
    name: "", listId: lists[0]?.id ?? "", accountIds: [], subject: "", heading: "", body: "",
    buttonText: "", buttonUrl: "", trackOpens: false, trackClicks: false,
  });
  const [files, setFiles] = useState<FileInfo[]>(savedFiles);
  const [result, setResult] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState("");
  const [find, setFind] = useState("");
  // The id once the draft is first saved, so later saves (and attachments) update the same draft.
  const [savedId, setSavedId] = useState(id);
  const picker = useRef<HTMLInputElement>(null);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => { setDraft((d) => ({ ...d, [k]: v })); setResult({}); };
  // Only the subject and message are written here: a campaign is named after its subject, and the heading and
  // button older campaigns had are left out.
  const content = (): Draft => ({ ...draft, name: "", heading: "", buttonText: "", buttonUrl: "", trackClicks: false });

  /** After the first save the address becomes the campaign's own page, so a refresh keeps the work. */
  const after = (r: ActionState) => {
    setResult(r);
    if (r.files) setFiles(r.files);
    if (r.id && !savedId) { setSavedId(r.id); window.history.replaceState(null, "", `/campaigns/${r.id}`); }
  };
  const save = () => start(async () => after(await saveCampaign(savedId, content())));

  const list = lists.find((l) => l.id === draft.listId);
  const chosen = senders.filter((s) => draft.accountIds.includes(s.id));
  const room = chosen.reduce((t, s) => t + left(s), 0);
  const batch = list ? Math.min(list.fresh, room) : 0;
  const missing = [!chosen.length && "an email ID to send from", !list && "a list to send to", !draft.subject.trim() && "a subject", !draft.body.trim() && "a message"].filter(Boolean) as string[];

  const send = () => {
    if (missing.length) return setResult({ error: `Add ${missing.join(", ")} first.` });
    if (later && !when) return setResult({ error: "Choose the date and time to send it." });
    start(async () => {
      const r = await launchCampaign(savedId, content(), later ? new Date(when).toISOString() : null);
      if (r.done && r.id) { router.push(`/campaigns/${r.id}?done=${encodeURIComponent(r.done)}`); router.refresh(); } else after(r);
    });
  };

  // Today's counts keep moving while emails go out, so the list is refreshed every 20 seconds while it is on screen.
  useEffect(() => {
    const tick = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 20_000);
    return () => clearInterval(tick);
  }, [router]);

  const toggle = (sid: string) => set("accountIds", draft.accountIds.includes(sid) ? draft.accountIds.filter((x) => x !== sid) : [...draft.accountIds, sid]);
  const ready = senders.filter((s) => !s.problem && left(s) > 0);
  const shownSenders = find ? senders.filter((s) => s.email.includes(find.toLowerCase())) : senders;
  const fromLabel = !chosen.length ? "Choose email IDs" : chosen.length === 1 ? chosen[0].email : chosen.length === senders.length ? `All ${chosen.length} email IDs` : `${chosen.length} email IDs`;

  const attach = (picked: FileList | null) => {
    const list = Array.from(picked ?? []);
    if (picker.current) picker.current.value = "";
    if (!list.length) return;
    if (files.length + list.length > MAX_FILES) return setResult({ error: `Attach up to ${MAX_FILES} files.` });
    if ([...files, ...list].reduce((t, f) => t + f.size, 0) > MAX_TOTAL) return setResult({ error: "Attachments can be up to 15 MB in total." });
    const form = new FormData();
    if (savedId) form.set("id", savedId);
    form.set("draft", JSON.stringify(content()));
    list.forEach((f) => form.append("files", f));
    start(async () => after(await attachCampaignFiles(form)));
  };
  const detach = (file: FileInfo) => savedId && start(async () => after(await removeCampaignFile(savedId, file.id)));

  return (
    <>
      <PageHead back={{ href: "/campaigns", label: "Send emails" }}
        title={status === "scheduled" ? "Scheduled email" : savedId ? "Edit email" : "Write new email"}
        action={<div className="row"><span className="fine" role="status">{pending ? "Saving…" : result.done === "Draft saved." ? "Draft saved" : ""}</span>{actions}</div>} />
      {status === "scheduled" && scheduledAt && <p className="notice">Scheduled for {new Date(scheduledAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}. Changes you save here are used when it sends.</p>}
      {!postalAddress && <p className="notice">Add your company’s postal address in <Link className="link" href="/settings">Settings</Link> before sending. The law requires it at the bottom of every marketing email.</p>}

      <section className="panel composer" aria-label="Campaign">
        <div className="form composer-fields">
          <div className="pair">
            <div className="field">
              <span>From</span>
              {senders.length ? (
                <details
                  className="from-pick"
                  onBlur={(e) => {
                    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && e.currentTarget.open) {
                      e.currentTarget.open = false;
                      e.currentTarget.querySelector("summary")?.focus();
                    }
                  }}
                >
                  <summary aria-label={`From ${fromLabel}`} title={fromLabel}><span>{fromLabel}</span><Icon name="next" size={16} /></summary>
                  <div className="from-menu">
                    {senders.length > 6 && <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find an email ID" aria-label="Find an email ID" />}
                    <p className="fine">Tick the email IDs to send from. Together they send to the next people on your list who haven’t been emailed yet.</p>
                    <div className="row">
                      {ready.length > 1 && <button type="button" className="inline-link" onClick={() => set("accountIds", ready.map((s) => s.id))}>Tick all with emails left</button>}
                      {draft.accountIds.length > 0 && <button type="button" className="inline-link" onClick={() => set("accountIds", [])}>Clear</button>}
                    </div>
                    <ul>{shownSenders.map((s) => {
                      if (s.problem) return (
                        <li key={s.id} className="is-broken">
                          <label title={s.problem}>
                            <input type="checkbox" disabled />
                            <span className="from-id"><span>{s.email}</span><span className="from-problem">{s.problem}</span></span>
                            <small><Link className="link" href={`/accounts/${s.id}`}>Check and fix</Link></small>
                          </label>
                        </li>
                      );
                      const full = left(s) === 0;
                      const share = s.dailyLimit ? Math.min(100, Math.round((s.used / s.dailyLimit) * 100)) : 100;
                      return (
                        <li key={s.id} className={full ? "is-full" : s.used > 0 ? "is-used" : undefined}>
                          <label>
                            <input type="checkbox" checked={draft.accountIds.includes(s.id)} onChange={() => toggle(s.id)} />
                            <span className="from-id">
                              <span>{s.email}</span>
                              <span className="from-meter" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
                            </span>
                            <small>{full ? <>All {num(s.dailyLimit)} sent today</> : <><b>{num(s.used)}</b> of {num(s.dailyLimit)} sent today</>}</small>
                          </label>
                        </li>
                      );
                    })}</ul>
                  </div>
                </details>
              ) : <div className="composer-empty">No connected email IDs. <Link className="link" href="/accounts/new">Connect one</Link></div>}
            </div>
            <div className="field">
              <span id="campaign-to">To</span>
              {lists.length ? (
                <div className="to-pick">
                  <select aria-labelledby="campaign-to" value={draft.listId} onChange={(e) => set("listId", e.target.value)}>
                    {lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({num(l.fresh)} of {num(l.size)} not emailed yet)</option>)}
                  </select>
                  <Icon name="next" size={16} />
                </div>
              ) : <div className="composer-empty">No contact lists yet. <Link className="link" href="/contacts/import">Import contacts</Link></div>}
            </div>
          </div>
          <label>
            Subject
            <input value={draft.subject} onChange={(e) => set("subject", e.target.value)} maxLength={200} placeholder="Enter your email subject" />
          </label>
          <label>
            Message
            <textarea id="campaign-message" className="composer-message" value={draft.body} onChange={(e) => set("body", e.target.value)} maxLength={20000} rows={8} placeholder="Write your message here…" />
          </label>
        </div>

        {files.length > 0 && <ul className="attach-list composer-files">{files.map((f) => (
          <li key={f.id}><Icon name="attach" size={15} /><span title={f.filename}>{f.filename}</span><small>{size(f.size)}</small>
            <button type="button" aria-label={`Remove ${f.filename}`} onClick={() => detach(f)} disabled={pending}><Icon name="close" size={14} /></button></li>
        ))}</ul>}

        {(result.error || result.fields) && (
          <div className="notice bad" role="alert">{result.error && <p>{result.error}</p>}{result.fields && <p>{Object.values(result.fields).join(" ")}</p>}</div>
        )}
        {result.done && result.done !== "Draft saved." && result.done !== "Attached." && result.done !== "Removed." && <p className="notice ok" role="status">{result.done}</p>}

        <div className="composer-foot">
          {status === "draft" && (
            <button className="btn" onClick={send} disabled={pending || !senders.length}>
              <Icon name={later ? "calendar" : "sent"} size={17} />{pending ? "Working…" : later ? "Schedule" : "Send"}
            </button>
          )}
          <input ref={picker} type="file" multiple hidden onChange={(e) => attach(e.currentTarget.files)} />
          <button type="button" className="btn outline" onClick={() => picker.current?.click()} disabled={pending} title="Attach files (up to 15 MB)"><Icon name="attach" size={16} />Attach files</button>
          {status === "draft" && (
            <div className="composer-schedule">
              <label><input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} />Send later</label>
              {later && <input className="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Date and time to send" />}
              <label title="Adds a hidden picture to see who opened the email"><input type="checkbox" checked={draft.trackOpens} onChange={(e) => set("trackOpens", e.target.checked)} />Track opens</label>
            </div>
          )}
          <button type="button" className="btn outline composer-save" onClick={save} disabled={pending}>Save draft</button>
        </div>
        {draft.trackOpens && <p className="fine composer-info">Open tracking adds a hidden picture to the email, and Gmail often puts emails with one in the Promotions tab. Leave it off to look like a personal email.</p>}
        {chosen.length > 0 && list && status === "draft" && (
          <p className="fine composer-info">{
            !list.fresh ? <>Everyone on {list.name} has already been emailed. Choose another list or import new contacts.</>
            : !room ? <>{chosen.length === 1 ? chosen[0].email : "These email IDs"} {chosen.length === 1 ? "has" : "have"} sent all {chosen.length === 1 ? "its" : "their"} emails for today. Choose another email ID, or use Send later.</>
            : <>Goes to the next <b>{num(batch)}</b> {batch === 1 ? "person" : "people"} on {list.name} who haven’t been emailed yet, from {chosen.length === 1 ? chosen[0].email : `${chosen.length} email IDs`}.{list.fresh > batch && <> {num(list.fresh - batch)} will be left for your next email ID.</>} People who unsubscribed are skipped.</>
          }</p>
        )}
      </section>
    </>
  );
}
