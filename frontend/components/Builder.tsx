"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";

const KEY = "mailvanta-draft";
const steps = ["Details", "Message", "Review"];
const blank = { name: "", from: "", list: "", subject: "", heading: "", body: "", button: "", link: "" };
type Draft = typeof blank;

export function Builder({ senders, lists }: { senders: string[]; lists: string[] }) {
  const empty = { ...blank, from: senders[0] ?? "", list: lists[0] ?? "" };
  const [draft, setDraft] = useState<Draft>(empty);
  const [step, setStep] = useState(0);
  const [phone, setPhone] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) { setDraft({ ...empty, ...JSON.parse(saved) }); setNote("Draft restored"); }
    } catch { /* storage blocked or draft unreadable: start fresh */ }
  }, []);

  const set = (k: keyof Draft) => (e: { target: { value: string } }) => { setDraft({ ...draft, [k]: e.target.value }); setNote(""); };
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(draft)); setNote("Draft saved in this browser"); }
    catch { setNote("This browser blocked saving the draft"); }
  };
  const missing = [!draft.name && "campaign name", !draft.subject && "subject line", !draft.body && "message", draft.button && !draft.link && "button link"].filter(Boolean);

  return (
    <>
      <div className="page-head"><div><Link className="link back" href="/campaigns"><Icon name="back" size={16} />Campaigns</Link><h1>{draft.name || "New campaign"}</h1></div>
        <div className="row"><span className="fine" role="status">{note}</span><button className="btn outline" onClick={save}>Save draft</button></div></div>
      <ol className="stepper">{steps.map((s, i) => <li key={s}><button aria-current={i === step ? "step" : undefined} onClick={() => setStep(i)}><span>{i + 1}</span>{s}</button></li>)}</ol>
      <div className="builder">
        <section className="panel form">
          {step === 0 && <>
            <label>Campaign name<input value={draft.name} onChange={set("name")} placeholder="January newsletter" /><small>Only your team sees this</small></label>
            <label>Send from{senders.length ? <select value={draft.from} onChange={set("from")}>{senders.map((s) => <option key={s}>{s}</option>)}</select> : <small>No email IDs yet. <Link className="link" href="/accounts/new">Connect one</Link></small>}</label>
            <label>Send to{lists.length ? <select value={draft.list} onChange={set("list")}>{lists.map((l) => <option key={l}>{l}</option>)}</select> : <small>No lists yet. <Link className="link" href="/contacts/import">Import contacts</Link></small>}</label>
          </>}
          {step === 1 && <>
            <label>Subject line<input value={draft.subject} onChange={set("subject")} /><small>{draft.subject.length} characters. Under 50 fits most phones.</small></label>
            <label>Heading<input value={draft.heading} onChange={set("heading")} /></label>
            <label>Message<textarea rows={7} value={draft.body} onChange={set("body")} /></label>
            <div className="pair"><label>Button text<input value={draft.button} onChange={set("button")} /></label><label>Button link<input type="url" placeholder="https://" value={draft.link} onChange={set("link")} /></label></div>
          </>}
          {step === 2 && <>
            <dl className="review">{([["Name", draft.name], ["From", draft.from], ["To", draft.list], ["Subject", draft.subject]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "Not set"}</dd></div>)}</dl>
            <p className="notice">{missing.length ? `Still needed: ${missing.join(", ")}.` : "Everything is filled in. Sending turns on once MailVanta’s backend is connected."}</p>
          </>}
          <div className="between">
            <button className="btn outline" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
            {step < 2 ? <button className="btn" onClick={() => setStep(step + 1)}>Continue to {steps[step + 1].toLowerCase()}</button> : <button className="btn" disabled>Schedule campaign</button>}
          </div>
        </section>
        <section className="preview" aria-label="Email preview">
          <div className="seg"><button aria-pressed={!phone} onClick={() => setPhone(false)}>Desktop</button><button aria-pressed={phone} onClick={() => setPhone(true)}>Phone</button></div>
          <article className={phone ? "email phone" : "email"}>
            <header><b>{draft.subject || "Your subject line"}</b><span>{draft.from}</span></header>
            <div><h2>{draft.heading || "Your heading"}</h2><p>{draft.body || "Your message appears here as you write it."}</p>{draft.button && <span className="mail-cta">{draft.button}</span>}</div>
            <footer>Unsubscribe</footer>
          </article>
        </section>
      </div>
    </>
  );
}
