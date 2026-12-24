"use client";
import { useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import "./attach.css";

// The same limits the server checks.
const MAX_FILES = 10;
const MAX_TOTAL = 15 * 1024 * 1024;
const size = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** A paperclip button and the chosen files, like Gmail. The files are sent with the form as "files". */
export function AttachFiles({ name = "files" }: { name?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState("");
  // The form sends what the file input holds, so it's rebuilt whenever files are added or removed.
  const keep = (list: File[]) => {
    const bag = new DataTransfer();
    list.forEach((f) => bag.items.add(f));
    if (input.current) input.current.files = bag.files;
    setFiles(list);
  };
  const add = (picked: FileList | null) => {
    const next = [...files, ...Array.from(picked ?? [])];
    if (next.length > MAX_FILES) { setProblem(`Attach up to ${MAX_FILES} files.`); keep(files); return; }
    if (next.reduce((t, f) => t + f.size, 0) > MAX_TOTAL) { setProblem("Attachments can be up to 15 MB in total."); keep(files); return; }
    setProblem("");
    keep(next);
  };
  // A fragment, so the chips and the button line up in the form's own footer row.
  return (
    <>
      <input ref={input} type="file" name={name} multiple hidden onChange={(e) => add(e.currentTarget.files)} />
      {files.length > 0 && (
        <ul className="attach-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              <Icon name="attach" size={15} /><span title={f.name}>{f.name}</span><small>{size(f.size)}</small>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => { setProblem(""); keep(files.filter((_, j) => j !== i)); }}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      {problem && <small className="attach-problem" role="alert">{problem}</small>}
      <button type="button" className="btn outline small attach-btn" onClick={() => input.current?.click()} title="Attach files (up to 15 MB)"><Icon name="attach" size={16} />Attach files</button>
    </>
  );
}
