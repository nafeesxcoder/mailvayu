"use client";
import { HeroStamp } from "@/components/HeroStamp";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { launchCampaign, saveCampaign, testCampaign, type ActionState } from "@/lib/campaigns/actions";
import { Icon } from "./Icon";

const steps = ["Details", "Message", "Review and send"];

export type Draft = {
  name: string; listId: string; accountIds: string[]; subject: string; heading: string; body: string;
  buttonText: string; buttonUrl: string; trackOpens: boolean; trackClicks: boolean;
};
type Props = {
  id: string | null;
  initial: Draft | null;
  status: "draft" | "scheduled";
  scheduledAt?: string | null;
  senders: { id: string; email: string; dailyLimit: number }[];
  lists: { id: string; name: string; size: number }[];
  postalAddress: string;
  me: string;
};

const TOKENS = ["{{first_name|there}}", "{{last_name}}", "{{company}}"];

export function Builder({ id, initial, status, scheduledAt, senders, lists, postalAddress, me }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(initial ?? {
    name: "", listId: lists[0]?.id ?? "", accountIds: senders.map((s) => s.id), subject: "", heading: "", body: "",
    buttonText: "", buttonUrl: "", trackOpens: true, trackClicks: true,
  });
  const [step, setStep] = useState(0);
  const [phone, setPhone] = useState(false);
  const [result, setResult] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"now" | "later">("now");
  const [when, setWhen] = useState("");
  const [testTo, setTestTo] = useState(me);
  // The id once the draft is first saved. Kept here so the builder stays where it is and later saves update the same draft.
  const [savedId, setSavedId] = useState(id);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => { setDraft({ ...draft, [k]: v }); setResult({}); };
  const text = (k: keyof Draft) => (e: { target: { value: string } }) => set(k, e.target.value as never);
  const toggleSender = (sid: string) => set("accountIds", draft.accountIds.includes(sid) ? draft.accountIds.filter((x) => x !== sid) : [...draft.accountIds, sid]);

  /** After the first save the address becomes the campaign's own page, so a refresh keeps the work. */
  const after = (r: ActionState) => {
    setResult(r);
    if (r.id && !savedId) { setSavedId(r.id); window.history.replaceState(null, "", `/campaigns/${r.id}`); }
  };
  const save = () => start(async () => after(await saveCampaign(savedId, draft)));
  const test = () => start(async () => after(await testCampaign(savedId, draft, testTo)));
  const send = () => start(async () => {
    const r = await launchCampaign(savedId, draft, mode === "later" ? (when ? new Date(when).toISOString() : "invalid") : null);
    if (r.done && r.id) { router.push(`/campaigns/${r.id}?done=${encodeURIComponent(r.done)}`); router.refresh(); } else after(r);
  });

  const list = lists.find((l) => l.id === draft.listId);
  const chosen = senders.filter((s) => draft.accountIds.includes(s.id));
  const perDay = chosen.reduce((t, s) => t + s.dailyLimit, 0);
  const missing = [
    !draft.name && "campaign name", !draft.subject && "subject line", !draft.body.trim() && "message",
    draft.buttonText && !draft.buttonUrl && "button link", !list && "a list", !chosen.length && "an email ID to send from",
    !postalAddress && "your postal address in Settings",
  ].filter(Boolean) as string[];
  const days = list && perDay ? Math.ceil(list.size / perDay) : 0;

  return (
    <>
      <div className="page-head"><div><HeroStamp art="features" /><Link className="link back" href="/campaigns"><Icon name="back" size={16} />Campaigns</Link><h1>{draft.name || "New campaign"}</h1></div>
        <div className="row"><span className="fine" role="status">{pending ? "Saving…" : result.done === "Draft saved." ? "Draft saved" : ""}</span>
          <button className="btn outline" onClick={save} disabled={pending}>Save draft</button></div></div>
      {status === "scheduled" && scheduledAt && <p className="notice">Scheduled for {new Date(scheduledAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}. Changes you save here are used when it sends.</p>}
      <ol className="stepper">{steps.map((s, i) => <li key={s}><button aria-current={i === step ? "step" : undefined} onClick={() => setStep(i)}><span>{i + 1}</span>{s}</button></li>)}</ol>
      <div className="builder">
        <section className="panel form">
          {step === 0 && <>
            <label>Campaign name<input value={draft.name} onChange={text("name")} maxLength={120} placeholder="January newsletter" /><small>Only your team sees this</small></label>
            <label>Send to
              {lists.length ? <select value={draft.listId} onChange={text("listId")}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.size.toLocaleString("en-US")})</option>)}</select>
                : <small>No lists yet. <Link className="link" href="/contacts/import">Import contacts</Link></small>}
            </label>
            <fieldset className="checks"><legend>Send from</legend>
              {senders.length ? senders.map((s) => <label key={s.id}><input type="checkbox" checked={draft.accountIds.includes(s.id)} onChange={() => toggleSender(s.id)} />{s.email}<span className="fine">up to {s.dailyLimit.toLocaleString("en-US")} a day</span></label>)
                : <p className="fine">No connected email IDs. <Link className="link" href="/accounts/new">Connect one</Link></p>}
              {chosen.length > 1 && <small>Recipients are shared between these {chosen.length} email IDs. Each person gets one email.</small>}
            </fieldset>
            <fieldset className="checks"><legend>Tracking</legend>
              <label><input type="checkbox" checked={draft.trackOpens} onChange={(e) => set("trackOpens", e.target.checked)} />Track opens</label>
              <label><input type="checkbox" checked={draft.trackClicks} onChange={(e) => set("trackClicks", e.target.checked)} />Track button clicks</label>
            </fieldset>
          </>}
          {step === 1 && <>
            <label>Subject line<input value={draft.subject} onChange={text("subject")} maxLength={200} /><small>{draft.subject.length} characters. Under 50 fits most phones.</small></label>
            <label>Heading<input value={draft.heading} onChange={text("heading")} maxLength={200} /></label>
            <label>Message<textarea rows={8} value={draft.body} onChange={text("body")} /><small>Personalise with {TOKENS.join(", ")}. The text after | is used when the contact has no first name.</small></label>
            <div className="pair"><label>Button text<input value={draft.buttonText} onChange={text("buttonText")} maxLength={60} /></label><label>Button link<input type="url" placeholder="https://" value={draft.buttonUrl} onChange={text("buttonUrl")} /></label></div>
          </>}
          {step === 2 && <>
            <dl className="review">{([["Name", draft.name], ["To", list ? `${list.name}, ${list.size.toLocaleString("en-US")} contacts` : ""], ["From", chosen.map((s) => s.email).join(", ")], ["Subject", draft.subject]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "Not set"}</dd></div>)}</dl>
            {missing.length ? <p className="notice">Still needed: {missing.join(", ")}.{!postalAddress && <> <Link href="/settings">Open Settings</Link></>}</p>
              : <p className="notice ok">Ready. {perDay.toLocaleString("en-US")} emails a day from {chosen.length} email {chosen.length === 1 ? "ID" : "IDs"}{days > 1 ? `, so this list takes about ${days} days` : ""}. Unsubscribed contacts are skipped.</p>}
            <div className="inline-form">
              <label>Send a test to<input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} /></label>
              <button className="btn outline" onClick={test} disabled={pending || !chosen.length}>Send test</button>
            </div>
            {result.done && result.done !== "Draft saved." && <p className="notice ok" role="status">{result.done}</p>}
            {status === "draft" && <fieldset className="checks"><legend>When</legend>
              <label><input type="radio" name="when" checked={mode === "now"} onChange={() => setMode("now")} />Send now</label>
              <label><input type="radio" name="when" checked={mode === "later"} onChange={() => setMode("later")} />Schedule for later</label>
              {mode === "later" && <input className="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Date and time" />}
            </fieldset>}
          </>}
          {/* Problems show right above the buttons, where the person just clicked. */}
          {(result.error || result.fields) && (
            <div className="notice bad" role="alert">
              {result.error && <p>{result.error}</p>}
              {result.fields && <p>{Object.values(result.fields).join(" ")}{step !== 1 && (result.fields.buttonUrl || result.fields.subject || result.fields.body) && <> <button type="button" className="inline-link" onClick={() => setStep(1)}>Fix it in Message</button></>}</p>}
            </div>
          )}
          {pending && <p className="notice" role="status">{step === 2 ? "Working on it…" : "Saving…"}</p>}
          <div className="between">
            <button className="btn outline" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
            {step < 2 ? <button className="btn" onClick={() => setStep(step + 1)}>Continue to {steps[step + 1].toLowerCase()} <Icon name="arrow" size={16} /></button>
              : status === "draft" && <button className="btn" disabled={pending || missing.length > 0} onClick={send}>{mode === "now" ? "Send campaign" : "Schedule campaign"}</button>}
          </div>
        </section>
        <section className="preview" aria-label="Email preview">
          <div className="seg" role="group" aria-label="Preview size"><button aria-pressed={!phone} onClick={() => setPhone(false)}><Icon name="desktop" size={17} />Desktop</button><button aria-pressed={phone} onClick={() => setPhone(true)}><Icon name="phone" size={17} />Phone</button></div>
          <article className={phone ? "email phone" : "email"}>
            <header><b>{draft.subject || "Your subject line"}</b><span>{chosen[0]?.email ?? "your email ID"}</span></header>
            <div><h2>{draft.heading || "Your heading"}</h2><p>{draft.body || "Your message appears here as you write it."}</p>{draft.buttonText && <span className="mail-cta">{draft.buttonText}</span>}</div>
            <footer>{postalAddress || "Your postal address"}<br />Unsubscribe</footer>
          </article>
        </section>
      </div>
    </>
  );
}
