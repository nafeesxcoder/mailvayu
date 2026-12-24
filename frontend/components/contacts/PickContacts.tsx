"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { deleteContacts } from "@/lib/contacts/actions";
import "./pick.css";

type Pick = { picked: number; onPage: number; total: number; all: boolean; noun: string; setAll: (all: boolean) => void; tickAll: (on: boolean) => void };
const PickContext = createContext<Pick>({ picked: 0, onPage: 0, total: 0, all: false, noun: "contacts", setAll: () => {}, tickAll: () => {} });
const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * The contacts table's form. It counts the ticked rows, so one box can tick the whole page, and then, like Gmail,
 * "Select all" can go on to every contact the search and list choose, on all pages. Without JavaScript the rows
 * can still be ticked and deleted.
 */
export function PickForm({ total, q, listId, children }: { total: number; q: string; listId: string; children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const [picked, setPicked] = useState(0);
  const [onPage, setOnPage] = useState(0);
  const [all, setAll] = useState(false);
  const boxes = () => [...(form.current?.querySelectorAll<HTMLInputElement>('input[name="ids"]') ?? [])];
  const recount = () => {
    const rows = boxes(), n = rows.filter((b) => b.checked).length;
    setOnPage(rows.length);
    setPicked(n);
    if (n < rows.length) setAll(false);
  };
  useEffect(recount, []);
  const tickAll = (on: boolean) => {
    for (const b of boxes()) b.checked = on;
    recount();
  };
  const noun = q || listId ? "matching contacts" : "contacts";
  return (
    <PickContext.Provider value={{ picked, onPage, total, all, noun, setAll, tickAll }}>
      <form ref={form} className="pick-form" action={deleteContacts} onChange={recount}>
        {all && <><input type="hidden" name="all" value="1" /><input type="hidden" name="q" value={q} /><input type="hidden" name="list" value={listId} /></>}
        {children}
      </form>
    </PickContext.Provider>
  );
}

/** Ticks or unticks every row on this page. Half ticked when only some are. */
export function PickAll() {
  const { picked, onPage, tickAll } = useContext(PickContext);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (box.current) box.current.indeterminate = picked > 0 && picked < onPage; }, [picked, onPage]);
  return <input ref={box} type="checkbox" aria-label="Select all contacts on this page" checked={onPage > 0 && picked === onPage} onChange={(e) => tickAll(e.target.checked)} />;
}

/**
 * Above the rows: the Select all box and the Delete button. When a whole page is ticked and there are more pages,
 * a line under it offers to select every contact, like Gmail.
 */
export function PickBar() {
  const { picked, onPage, total, all, noun, setAll, tickAll } = useContext(PickContext);
  const more = onPage > 0 && picked === onPage && total > onPage;
  return (
    <>
      <div className="pick-bar">
        <label><PickAll />Select all</label>
        <DeletePicked />
      </div>
      {more && (all
        ? <p className="pick-more" role="status">All {fmt(total)} {noun} are selected. <button type="button" onClick={() => tickAll(false)}>Clear selection</button></p>
        : <p className="pick-more" role="status">All {fmt(onPage)} contacts on this page are selected. <button type="button" onClick={() => setAll(true)}>Select all {fmt(total)} {noun}</button></p>)}
    </>
  );
}

/** Deletes what's ticked, after asking with the exact number. Shown only while something is ticked. */
export function DeletePicked() {
  const { picked, total, all, noun } = useContext(PickContext);
  const n = all ? total : picked;
  const ask = all ? `Delete all ${fmt(n)} ${noun}? This can’t be undone.` : n === 1 ? "Delete this contact? This can’t be undone." : `Delete these ${fmt(n)} contacts? This can’t be undone.`;
  return (
    <button className="btn outline danger small" onClick={(e) => { if (!confirm(ask)) e.preventDefault(); }}>
      {all ? `Delete all ${fmt(n)}` : n > 1 ? `Delete ${fmt(n)} selected` : "Delete selected"}
    </button>
  );
}
