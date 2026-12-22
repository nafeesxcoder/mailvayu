"use client";
import Link from "next/link";
import { useActionState, type ReactNode } from "react";
import { blockEmail, createList, importContacts, renameList, saveContact, type ActionState } from "@/lib/contacts/actions";

type List = { id: string; name: string };
const CONSENT_SOURCES = ["Existing customer", "Website signup form", "Event or meeting", "Asked in person", "Other"];
const fmt = (n: number) => n.toLocaleString("en-US");
const count = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;

function Problem({ state, name }: { state: ActionState; name: string }) {
  const text = state.fields?.[name];
  return text ? <small className="error" id={`${name}-error`}>{text}</small> : null;
}
const invalid = (state: ActionState, name: string) => (state.fields?.[name] ? ({ "aria-invalid": true, "aria-describedby": `${name}-error` } as const) : {});
function Status({ state }: { state: ActionState }) {
  if (state.error) return <p className="notice bad" role="alert">{state.error}</p>;
  if (state.done && !state.report) return <p className="notice ok" role="status">{state.done}</p>;
  return null;
}

function Consent({ state, value }: { state: ActionState; value?: string }) {
  return (
    <label>How did they agree to get email?
      <input name="consentSource" list="consent-sources" required maxLength={120} defaultValue={state.values?.consentSource ?? value} placeholder="Existing customer" {...invalid(state, "consentSource")} />
      <datalist id="consent-sources">{CONSENT_SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
      <Problem state={state} name="consentSource" />
      <small>Only add people who agreed to hear from you. This is kept as a record.</small>
    </label>
  );
}

type Contact = { id: string; email: string; firstName: string; lastName: string; company: string; consentSource: string; listIds: string[] };

export function ContactForm({ contact, lists }: { contact?: Contact; lists: List[] }) {
  const [state, action, pending] = useActionState(saveContact, {});
  const v = (k: "email" | "firstName" | "lastName" | "company") => state.values?.[k] ?? contact?.[k];
  const chosen = new Set(contact?.listIds ?? []);
  return (
    <form className="panel form" action={action}>
      <Status state={state} />
      {contact && <input type="hidden" name="id" value={contact.id} />}
      <label>Email<input name="email" type="email" required maxLength={254} defaultValue={v("email")} {...invalid(state, "email")} /><Problem state={state} name="email" /></label>
      <div className="pair">
        <label>First name<input name="firstName" maxLength={60} defaultValue={v("firstName")} autoComplete="off" /></label>
        <label>Last name<input name="lastName" maxLength={60} defaultValue={v("lastName")} autoComplete="off" /></label>
      </div>
      <label>Company<input name="company" maxLength={120} defaultValue={v("company")} autoComplete="off" /></label>
      <Consent state={state} value={contact?.consentSource} />
      <fieldset className="checks"><legend>Lists</legend>
        {lists.length ? lists.map((l) => <label key={l.id}><input type="checkbox" name="lists" value={l.id} defaultChecked={chosen.has(l.id)} />{l.name}</label>)
          : <p className="fine">No lists yet. <Link className="link" href="/contacts/lists">Create a list</Link></p>}
      </fieldset>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : contact ? "Save contact" : "Add contact"}</button><Link className="btn outline" href="/contacts">Cancel</Link></div>
    </form>
  );
}

export function ImportForm({ lists }: { lists: List[] }) {
  const [state, action, pending] = useActionState(importContacts, {});
  const r = state.report;
  return (
    <>
      {r && state.done && (
        <section className="panel report" role="status">
          <h2>Import finished</h2>
          <dl className="review">
            <div><dt>Added</dt><dd>{count(r.added, "new contact", "new contacts")} to “{r.listName}”</dd></div>
            {r.updated > 0 && <div><dt>Updated</dt><dd>{count(r.updated, "contact that was", "contacts that were")} already saved</dd></div>}
            {r.unchanged > 0 && <div><dt>Already saved</dt><dd>{count(r.unchanged, "saved contact was", "saved contacts were")} added to the list without changes</dd></div>}
            {r.duplicates > 0 && <div><dt>Repeated</dt><dd>{count(r.duplicates, "row repeated an email", "rows repeated an email")} from earlier in the file and {r.duplicates === 1 ? "was" : "were"} skipped</dd></div>}
            {r.suppressed > 0 && <div><dt>Won’t get email</dt><dd>{count(r.suppressed, "contact is", "contacts are")} on your unsubscribe list and will be skipped when sending</dd></div>}
            {r.invalidCount > 0 && <div><dt>Skipped</dt><dd>{count(r.invalidCount, "row had", "rows had")} no valid email</dd></div>}
          </dl>
          <div className="row"><Link className="btn" href="/contacts">View contacts</Link><a className="btn outline" href="/contacts/import">Import another file</a></div>
        </section>
      )}
      {r && r.invalid.length > 0 && <InvalidRows report={r} />}
      {!state.done && (
        <form className="panel form" action={action}>
          <Status state={state} />
          <label>CSV file
            <input name="file" type="file" accept=".csv,text/csv" required {...invalid(state, "file")} />
            <Problem state={state} name="file" />
            <small>Up to 5 MB. The first row must have column names, including one called “Email”. “First name”, “Last name”, “Name” and “Company” are read too.</small>
          </label>
          <div className="pair">
            <label>Add to list
              <select name="listId" defaultValue={state.values?.listId ?? ""} {...invalid(state, "listId")}>
                <option value="">New list…</option>
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <Problem state={state} name="listId" />
            </label>
            <label>New list name<input name="newList" maxLength={80} defaultValue={state.values?.newList} placeholder="January import" /><small>Used when “New list…” is chosen</small></label>
          </div>
          <Consent state={state} />
          <label className="check"><input type="checkbox" name="updateExisting" defaultChecked={state.values?.updateExisting === "on"} />Update names and company of contacts already saved</label>
          <div className="row"><button className="btn" disabled={pending}>{pending ? "Importing…" : "Import contacts"}</button><Link className="btn outline" href="/contacts">Cancel</Link></div>
        </form>
      )}
    </>
  );
}

function InvalidRows({ report }: { report: NonNullable<ActionState["report"]> }) {
  return (
    <section className="panel flush"><h2>Rows we skipped</h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Skipped rows"><table className="records">
        <thead><tr><th className="n">Row</th><th>Email in file</th><th>Problem</th></tr></thead>
        <tbody>{report.invalid.map((r) => <tr key={r.row}><td className="record-name n" data-label="Row">{r.row}</td><td data-label="Email in file">{r.value || "–"}</td><td data-label="Problem">{r.reason}</td></tr>)}</tbody>
      </table></div>
      {report.invalidCount > report.invalid.length && <p className="fine pad">Showing the first {report.invalid.length} of {fmt(report.invalidCount)}.</p>}
    </section>
  );
}

export function NewListForm() {
  const [state, action, pending] = useActionState(createList, {});
  return (
    <form className="inline-form" action={action} key={state.done}>
      <label>New list<input name="name" required maxLength={80} placeholder="Newsletter" defaultValue={state.done ? "" : state.values?.name} {...invalid(state, "name")} /></label>
      <button className="btn" disabled={pending}>{pending ? "Creating…" : "Create list"}</button>
      <Problem state={state} name="name" /><Status state={state} />
    </form>
  );
}

export function RenameListForm({ list }: { list: List }) {
  const [state, action, pending] = useActionState(renameList, {});
  return (
    <details className="rename"><summary>Rename</summary>
      <form className="inline-form" action={action}>
        <input type="hidden" name="id" value={list.id} />
        <label><span className="sr">New name for {list.name}</span><input name="name" required maxLength={80} defaultValue={state.values?.name ?? list.name} {...invalid(state, "name")} /></label>
        <button className="btn small" disabled={pending}>Save</button>
        <Problem state={state} name="name" /><Status state={state} />
      </form>
    </details>
  );
}

export function BlockForm() {
  const [state, action, pending] = useActionState(blockEmail, {});
  return (
    <form className="inline-form" action={action} key={state.done}>
      <label>Stop emailing an address<input name="email" type="email" required maxLength={254} placeholder="name@example.com" defaultValue={state.done ? "" : state.values?.email} {...invalid(state, "email")} /></label>
      <button className="btn" disabled={pending}>{pending ? "Adding…" : "Add to list"}</button>
      <Problem state={state} name="email" /><Status state={state} />
    </form>
  );
}

/** A submit button that asks first. Without JavaScript it simply submits. */
export function ConfirmButton({ children, message, className = "btn outline danger" }: { children: ReactNode; message: string; className?: string }) {
  return <button className={className} onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>{children}</button>;
}
