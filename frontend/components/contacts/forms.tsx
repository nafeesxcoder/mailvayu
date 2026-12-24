"use client";
import Link from "next/link";
import { useActionState, useState, type ReactNode } from "react";
import { addContacts, blockEmail, createList, importContacts, renameList, saveContact, type ActionState } from "@/lib/contacts/actions";

type List = { id: string; name: string };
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

/** Different addresses in the box, counted as you type. The server reads them properly when you add. */
const countAddresses = (text: string) => new Set(text.toLowerCase().match(/[^\s<>,;"'()]+@[^\s<>,;"'()]+/g) ?? []).size;

/**
 * Adds people by hand. Only the email address is needed: type one, or paste many at once. A name and company
 * can be added when it's one person. Everyone goes into a list, so a campaign can be sent to them.
 */
export function AddContactsForm({ lists, defaultListId, defaultListName }: { lists: List[]; defaultListId: string; defaultListName: string }) {
  const [state, action, pending] = useActionState(addContacts, {});
  // What's typed belongs to the result it was typed after; a new result puts back what's left to fix.
  const [typed, setTyped] = useState<{ after: ActionState; text: string } | null>(null);
  const [picked, setPicked] = useState<{ after: ActionState; id: string } | null>(null);
  const text = typed?.after === state ? typed.text : state.values?.emails ?? "";
  const listId = picked?.after === state ? picked.id : state.values?.listId ?? defaultListId;
  const n = countAddresses(text);
  return (
    <form className="panel form" action={action}>
      <Status state={state} />
      <label>Email addresses
        <textarea name="emails" rows={6} required value={text} onChange={(e) => setTyped({ after: state, text: e.target.value })}
          placeholder={"name@company.com\nanother@business.com"} spellCheck={false} autoComplete="off" {...invalid(state, "emails")} />
        <Problem state={state} name="emails" />
        <small>{n ? `${count(n, "email address", "email addresses")} ready to add.` : "Type one, or paste many: one per line or separated by commas."}</small>
      </label>
      {/* Hidden rather than removed while there are several addresses, so what's typed here isn't lost. */}
      <details className="advanced" hidden={n > 1}>
        <summary>Add a name and company (optional)</summary>
        <div className="form">
          <div className="pair">
            <label>First name<input name="firstName" maxLength={60} defaultValue={state.values?.firstName} autoComplete="off" /></label>
            <label>Last name<input name="lastName" maxLength={60} defaultValue={state.values?.lastName} autoComplete="off" /></label>
          </div>
          <label>Company<input name="company" maxLength={120} defaultValue={state.values?.company} autoComplete="off" /></label>
        </div>
      </details>
      <div className="pair">
        {lists.length > 0 && (
          <label>Add to list
            {/* Not controlled: React resets the form after adding, and a controlled select would show its first option.
                The key makes it start again when the server's choice changes, such as a list just made. */}
            <select key={`${state.values?.listId ?? ""}|${defaultListId}`} name="listId" defaultValue={listId} onChange={(e) => setPicked({ after: state, id: e.target.value })} {...invalid(state, "listId")}>
              <option value="">New list…</option>
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <Problem state={state} name="listId" />
          </label>
        )}
        {listId === "" && <label>{lists.length ? "New list name" : "Add to list"}<input name="newList" maxLength={80} defaultValue={state.values?.newList ?? defaultListName} placeholder={defaultListName} /></label>}
      </div>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Adding…" : n > 1 ? `Add ${fmt(n)} contacts` : "Add contact"}</button><Link className="btn outline" href="/contacts">Cancel</Link></div>
    </form>
  );
}

type Contact = { id: string; email: string; firstName: string; lastName: string; company: string; consentSource: string; listIds: string[] };

/** Changes a saved contact. Only the email is needed. */
export function ContactForm({ contact, lists }: { contact: Contact; lists: List[] }) {
  const [state, action, pending] = useActionState(saveContact, {});
  const v = (k: "email" | "firstName" | "lastName" | "company" | "consentSource") => state.values?.[k] ?? contact[k];
  const chosen = new Set(contact.listIds);
  return (
    <form className="panel form" action={action}>
      <Status state={state} />
      <input type="hidden" name="id" value={contact.id} />
      <label>Email<input name="email" type="email" required maxLength={254} defaultValue={v("email")} {...invalid(state, "email")} /><Problem state={state} name="email" /></label>
      <div className="pair">
        <label>First name<input name="firstName" maxLength={60} defaultValue={v("firstName")} autoComplete="off" /></label>
        <label>Last name<input name="lastName" maxLength={60} defaultValue={v("lastName")} autoComplete="off" /></label>
      </div>
      <label>Company<input name="company" maxLength={120} defaultValue={v("company")} autoComplete="off" /></label>
      <label>Source
        <input name="consentSource" maxLength={120} defaultValue={v("consentSource")} autoComplete="off" {...invalid(state, "consentSource")} />
        <Problem state={state} name="consentSource" />
        <small>Optional. Where this contact came from, like a website or an event.</small>
      </label>
      <fieldset className="checks"><legend>Lists</legend>
        {lists.length ? lists.map((l) => <label key={l.id}><input type="checkbox" name="lists" value={l.id} defaultChecked={chosen.has(l.id)} />{l.name}</label>)
          : <p className="fine">No lists yet. <Link className="link" href="/contacts/lists">Create a list</Link></p>}
      </fieldset>
      <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : "Save contact"}</button><Link className="btn outline" href="/contacts">Cancel</Link></div>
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
            <input name="file" type="file" accept=".csv,.txt,text/csv,text/plain" required {...invalid(state, "file")} />
            <Problem state={state} name="file" />
            <small>Up to 5 MB. A column of email addresses is all you need, with or without a heading. First name, Last name and Company columns are read too if the file has them.</small>
          </label>
          <a className="link csv-template" href="/contacts-template.csv" download>Download CSV template</a>
          <div className="pair list-destination">
            <label>Add to list
              <select name="listId" defaultValue={state.values?.listId ?? ""} {...invalid(state, "listId")}>
                <option value="">New list…</option>
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <Problem state={state} name="listId" />
            </label>
            <label>New list name<input name="newList" maxLength={80} defaultValue={state.values?.newList} placeholder="Uses the file name" /></label>
          </div>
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
      <label>Email address to block<input name="email" type="email" required maxLength={254} placeholder="name@example.com" defaultValue={state.done ? "" : state.values?.email} {...invalid(state, "email")} /></label>
      <button className="btn" disabled={pending}>{pending ? "Adding…" : "Add to list"}</button>
      <Problem state={state} name="email" /><Status state={state} />
    </form>
  );
}

/** A submit button that asks first. Without JavaScript it simply submits. */
export function ConfirmButton({ children, message, className = "btn outline danger" }: { children: ReactNode; message: string; className?: string }) {
  return <button className={className} onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>{children}</button>;
}
