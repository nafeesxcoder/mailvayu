"use client";
import { useActionState, useState, type ComponentProps } from "react";
import { Icon } from "@/components/Icon";
import { AttachFiles } from "@/components/mail/AttachFiles";
import { compose, type ReplyState } from "@/lib/inbox/actions";
import "./compose.css";

const copies = ["cc", "bcc"] as const;
const labels = { cc: "Cc", bcc: "Bcc" };

/** Keep native multiple-email editing and validation, then wrap the addresses for review. */
function Recipients({ defaultValue, ...props }: ComponentProps<"input">) {
  const [value, setValue] = useState(String(defaultValue ?? ""));
  const addresses = value.split(",").map((email) => email.trim()).filter(Boolean);
  return (
    <div className="compose-emails">
      <input {...props} type="email" multiple maxLength={2000} value={value} onChange={(e) => setValue(e.currentTarget.value)} />
      {addresses.length > 0 && !props["aria-invalid"] && (
        <div className="compose-preview" aria-hidden="true">
          {addresses.map((email, i) => <span key={i}>{email}</span>)}
        </div>
      )}
    </div>
  );
}

export function ComposeForm({ accounts, to, from }: { accounts: { id: string; email: string }[]; to?: string; from?: string }) {
  const [state, action, pending] = useActionState<ReplyState & { values?: Record<string, string> }, FormData>(compose, {});
  const v = state.values ?? {};
  const [senderId, setSenderId] = useState(v.accountId ?? from);
  const sender = accounts.find((a) => a.id === senderId) ?? accounts[0];
  const [shown, setShown] = useState({ cc: Boolean(v.cc || state.fields?.cc), bcc: Boolean(v.bcc || state.fields?.bcc) });
  const error = (key: string) => state.fields?.[key] && (
    <small className="compose-error" role="alert" id={`new-email-${key}-error`}>{state.fields[key]}</small>
  );
  const field = (key: string) => ({
    id: `new-email-${key}`, name: key,
    "aria-invalid": state.fields?.[key] ? true : undefined,
    "aria-describedby": state.fields?.[key] ? `new-email-${key}-error` : undefined,
  });

  // Success redirects to the conversation. A validation error must keep the sender and chosen files.
  return (
    <form className="inbox-compose" action={action} onReset={(event) => event.preventDefault()}>
      <header>
        <h1><span><Icon name="write" size={19} /></span>New email</h1>
        <label className="compose-from">
          From
          <span>
            <b aria-hidden="true">{sender.email[0].toUpperCase()}</b>
            <select {...field("accountId")} value={sender.id} title={sender.email} onChange={(e) => setSenderId(e.currentTarget.value)}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
            </select>
          </span>
        </label>
      </header>
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      {error("accountId")}
      <div className="compose-fields">
        <div className="compose-field">
          <label htmlFor="new-email-to">To</label>
          <Recipients {...field("to")} required defaultValue={v.to ?? to}
            placeholder="Add recipients" aria-describedby={state.fields?.to ? "new-email-to-error" : "recipient-hint"} />
          <small id="recipient-hint">Separate addresses with commas</small>
          <div className="compose-copy-actions">
            {copies.map((key) => !shown[key] && (
              <button key={key} type="button" onClick={() => setShown({ ...shown, [key]: true })}>{labels[key]}</button>
            ))}
          </div>
        </div>
        {error("to")}
        {copies.map((key) => shown[key] && (
          <div key={key}>
            <div className="compose-field">
              <label htmlFor={`new-email-${key}`}>{labels[key]}</label>
              <Recipients {...field(key)} autoFocus defaultValue={v[key]}
                placeholder={key === "cc" ? "Copy recipients" : "Blind copy recipients"} />
              <button type="button" aria-label={`Remove ${labels[key]}`} onClick={() => setShown({ ...shown, [key]: false })}>
                <Icon name="close" size={15} />
              </button>
            </div>
            {error(key)}
          </div>
        ))}
        <div className="compose-field">
          <label htmlFor="new-email-subject">Subject</label>
          <input {...field("subject")} placeholder="Enter a subject" required maxLength={200} defaultValue={v.subject} />
        </div>
        {error("subject")}
      </div>
      <textarea {...field("body")} aria-label="Message" placeholder="Write your message here…" rows={6}
        required maxLength={20000} defaultValue={v.body} />
      {error("body")}
      <footer className="compose-foot">
        <button type="submit" className="btn" disabled={pending}><Icon name="sent" size={17} />{pending ? "Sending…" : "Send email"}</button>
        <AttachFiles />
        <small className="attachment-limit">Up to 15 MB in attachments</small>
      </footer>
    </form>
  );
}
