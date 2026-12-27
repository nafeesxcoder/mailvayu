// Contacts, lists and the suppression list. Every function takes the caller's workspace id and
// only ever touches rows in that workspace.
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import * as z from "zod";
import { db } from "../db/index.ts";
import { contacts, listMembers, lists, suppressions } from "../db/schema.ts";
import { findColumns, parseCsv } from "./csv.ts";

/** `left` is what to put back in the box after adding by hand: the entries that weren't addresses. */
export type Result = { error?: string; fields?: Record<string, string>; done?: string; id?: string; left?: string };
type Form = Record<string, unknown>;

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));
const short = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer`).catch("");
/** Where a contact came from. Optional: imports and adding by hand fill it in themselves. */
const source = z.string().trim().max(120, "Use 120 characters or fewer").default("");
const uuidLike = z.uuid();
const listName = z.string().trim().min(1, "Enter a list name").max(80, "Use 80 characters or fewer");

export const PAGE_SIZE = 50;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 50_000;
/** Addresses added in one go by typing or pasting them. */
export const MAX_TYPED = 10_000;
/** The list people go into when no list is chosen. */
export const DEFAULT_LIST = "My contacts";

function invalid(error: z.ZodError): Result {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[String(issue.path[0])] ??= issue.message;
  return { fields };
}
const ids = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []).filter((x): x is string => uuidLike.safeParse(x).success);
const isUnique = (e: unknown) => (e as { cause?: { code?: string } }).cause?.code === "23505" || (e as { code?: string }).code === "23505";

/* ---------- reading ---------- */

/** The contacts a search and a list choose, as on the contacts page. */
function matching(workspaceId: string, opts: { q?: string; listId?: string }) {
  const q = opts.q?.trim().slice(0, 100);
  const like = q && `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return and(
    eq(contacts.workspaceId, workspaceId),
    like ? or(ilike(contacts.email, like), ilike(contacts.firstName, like), ilike(contacts.lastName, like), ilike(contacts.company, like)) : undefined,
    opts.listId && uuidLike.safeParse(opts.listId).success
      ? inArray(contacts.id, db.select({ id: listMembers.contactId }).from(listMembers).where(and(eq(listMembers.workspaceId, workspaceId), eq(listMembers.listId, opts.listId))))
      : undefined,
  );
}

/** When a campaign last sent this address an email, including one that bounced; null when none has gone yet. */
const lastEmailed = (workspaceId: string) =>
  sql<Date | null>`(select max(coalesce(r.sent_at, r.bounced_at)) from campaign_recipients r where r.workspace_id = ${workspaceId} and r.email = ${contacts.email} and (r.status = 'sent' or r.bounced_at is not null))`.mapWith((v: string | Date | null) => (v ? new Date(v) : null));
const queuedOrSent = (workspaceId: string) =>
  sql`exists (select 1 from campaign_recipients r where r.workspace_id = ${workspaceId} and r.email = ${contacts.email} and r.status in ('sent', 'sending', 'pending'))`;

export async function listContacts(workspaceId: string, opts: { q?: string; listId?: string; page?: number }) {
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const where = matching(workspaceId, opts);
  const [rows, [{ total }]] = await Promise.all([
    db.select({
      id: contacts.id, email: contacts.email, firstName: contacts.firstName, lastName: contacts.lastName, company: contacts.company,
      consentSource: contacts.consentSource, createdAt: contacts.createdAt, suppressed: suppressions.reason,
      emailedAt: lastEmailed(workspaceId), queued: queuedOrSent(workspaceId).mapWith(Boolean),
    }).from(contacts)
      .leftJoin(suppressions, and(eq(suppressions.workspaceId, contacts.workspaceId), eq(suppressions.email, contacts.email)))
      .where(where).orderBy(asc(contacts.createdAt), asc(contacts.email)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
    db.select({ total: count() }).from(contacts).where(where),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function getContact(workspaceId: string, id: string) {
  if (!uuidLike.safeParse(id).success) return null;
  const [row] = await db.select({
    id: contacts.id, email: contacts.email, firstName: contacts.firstName, lastName: contacts.lastName, company: contacts.company,
    consentSource: contacts.consentSource, createdAt: contacts.createdAt, suppressed: suppressions.reason,
  }).from(contacts)
    .leftJoin(suppressions, and(eq(suppressions.workspaceId, contacts.workspaceId), eq(suppressions.email, contacts.email)))
    .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, id)));
  if (!row) return null;
  const memberOf = await db.select({ listId: listMembers.listId }).from(listMembers).where(and(eq(listMembers.workspaceId, workspaceId), eq(listMembers.contactId, id)));
  return { ...row, listIds: memberOf.map((m) => m.listId) };
}

export async function getLists(workspaceId: string) {
  return db.select({ id: lists.id, name: lists.name, createdAt: lists.createdAt, size: sql<number>`count(${listMembers.contactId})::int` })
    .from(lists).leftJoin(listMembers, eq(listMembers.listId, lists.id))
    .where(eq(lists.workspaceId, workspaceId)).groupBy(lists.id).orderBy(asc(lists.name));
}

/** For each list, how many people can still get their first email: never emailed and not suppressed. */
export async function notEmailedCounts(workspaceId: string): Promise<Record<string, number>> {
  const rows = await db.select({ listId: listMembers.listId, n: count() }).from(listMembers).innerJoin(contacts, eq(contacts.id, listMembers.contactId))
    .where(and(eq(listMembers.workspaceId, workspaceId),
      sql`not exists (select 1 from suppressions s where s.workspace_id = ${workspaceId} and s.email = ${contacts.email})`,
      sql`not ${queuedOrSent(workspaceId)}`))
    .groupBy(listMembers.listId);
  return Object.fromEntries(rows.map((r) => [r.listId, Number(r.n)]));
}

export async function contactTotals(workspaceId: string) {
  const [[c], [s]] = await Promise.all([
    db.select({ n: count() }).from(contacts).where(eq(contacts.workspaceId, workspaceId)),
    db.select({ n: count() }).from(suppressions).where(eq(suppressions.workspaceId, workspaceId)),
  ]);
  return { contacts: c.n, suppressed: s.n };
}

/* ---------- contacts ---------- */

const contactSchema = z.object({ email, firstName: short(60), lastName: short(60), company: short(120), consentSource: source });

async function setMembership(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], workspaceId: string, contactId: string, listIds: string[]) {
  await tx.delete(listMembers).where(and(eq(listMembers.workspaceId, workspaceId), eq(listMembers.contactId, contactId)));
  // Only lists that really belong to this workspace; the foreign keys would refuse others anyway.
  const owned = listIds.length ? await tx.select({ id: lists.id }).from(lists).where(and(eq(lists.workspaceId, workspaceId), inArray(lists.id, listIds))) : [];
  if (owned.length) await tx.insert(listMembers).values(owned.map((l) => ({ workspaceId, listId: l.id, contactId })));
}

export async function saveContact(workspaceId: string, form: Form): Promise<Result> {
  const parsed = contactSchema.safeParse(form);
  if (!parsed.success) return invalid(parsed.error);
  const id = form.id === undefined || form.id === "" ? null : String(form.id);
  if (id !== null && !uuidLike.safeParse(id).success) return { error: "This contact no longer exists." };
  try {
    return await db.transaction(async (tx) => {
      const values = { ...parsed.data, updatedAt: new Date() };
      const [row] = id
        ? await tx.update(contacts).set(values).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, id))).returning({ id: contacts.id })
        : await tx.insert(contacts).values({ ...values, workspaceId }).returning({ id: contacts.id });
      if (!row) return { error: "This contact no longer exists." };
      await setMembership(tx, workspaceId, row.id, ids(form.lists));
      return { id: row.id, done: id ? "Contact saved." : "Contact added." };
    });
  } catch (e) {
    if (isUnique(e)) return { fields: { email: "A contact with this email already exists." } };
    throw e;
  }
}

export async function deleteContacts(workspaceId: string, contactIds: unknown) {
  const list = ids(contactIds);
  if (!list.length) return 0;
  const gone = await db.delete(contacts).where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, list))).returning({ id: contacts.id });
  return gone.length;
}

/**
 * Deletes every contact a search and a list choose, on all pages: "Select all" on the contacts page.
 * A list id that isn't one deletes nothing, rather than being ignored and deleting everyone.
 * Unsubscribed people stay on the unsubscribe list.
 */
export async function deleteMatching(workspaceId: string, opts: { q?: unknown; listId?: unknown }) {
  const q = typeof opts.q === "string" ? opts.q : "";
  const listId = typeof opts.listId === "string" ? opts.listId : "";
  if (listId && !uuidLike.safeParse(listId).success) return 0;
  const { rowCount } = await db.delete(contacts).where(matching(workspaceId, { q, listId }));
  return rowCount ?? 0;
}

/* ---------- lists ---------- */

export async function createList(workspaceId: string, form: Form): Promise<Result> {
  const parsed = z.object({ name: listName }).safeParse(form);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const [row] = await db.insert(lists).values({ workspaceId, name: parsed.data.name }).returning({ id: lists.id });
    return { id: row.id, done: `List “${parsed.data.name}” created.` };
  } catch (e) {
    if (isUnique(e)) return { fields: { name: "You already have a list with this name." } };
    throw e;
  }
}

export async function renameList(workspaceId: string, form: Form): Promise<Result> {
  const parsed = z.object({ id: uuidLike, name: listName }).safeParse(form);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const [row] = await db.update(lists).set({ name: parsed.data.name }).where(and(eq(lists.workspaceId, workspaceId), eq(lists.id, parsed.data.id))).returning({ id: lists.id });
    return row ? { done: "List renamed." } : { error: "This list no longer exists." };
  } catch (e) {
    if (isUnique(e)) return { fields: { name: "You already have a list with this name." } };
    throw e;
  }
}

/** Deletes the list only. Its contacts stay in the workspace. */
export async function deleteList(workspaceId: string, id: unknown) {
  if (!uuidLike.safeParse(id).success) return false;
  const gone = await db.delete(lists).where(and(eq(lists.workspaceId, workspaceId), eq(lists.id, id as string))).returning({ id: lists.id });
  return gone.length > 0;
}

/* ---------- suppression list ---------- */

export async function getSuppressions(workspaceId: string, q?: string) {
  const like = q?.trim() && `%${q.trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db.select({ email: suppressions.email, reason: suppressions.reason, createdAt: suppressions.createdAt }).from(suppressions)
    .where(and(eq(suppressions.workspaceId, workspaceId), like ? ilike(suppressions.email, like) : undefined))
    .orderBy(desc(suppressions.createdAt)).limit(500);
}

export async function suppress(workspaceId: string, address: unknown, reason: "unsubscribed" | "bounced" | "complained" | "manual"): Promise<Result> {
  const parsed = email.safeParse(address);
  if (!parsed.success) return invalid(z.object({ email }).safeParse({ email: address }).error!);
  // An unsubscribe or complaint is never downgraded to a weaker reason.
  await db.insert(suppressions).values({ workspaceId, email: parsed.data, reason }).onConflictDoNothing();
  return { done: `${parsed.data} won’t get any more emails.` };
}

/**
 * Only addresses you blocked yourself, or that bounced, can be emailed again.
 * People who unsubscribed or marked mail as spam asked to stop, so that can't be undone here.
 */
export async function unsuppress(workspaceId: string, address: unknown) {
  const parsed = email.safeParse(address);
  if (!parsed.success) return false;
  const gone = await db.delete(suppressions).where(and(eq(suppressions.workspaceId, workspaceId), eq(suppressions.email, parsed.data), inArray(suppressions.reason, ["manual", "bounced"]))).returning({ email: suppressions.email });
  return gone.length > 0;
}

/* ---------- saving many at once ---------- */

export type ImportReport = {
  added: number; updated: number; unchanged: number; duplicates: number; suppressed: number;
  invalid: { row: number; value: string; reason: string }[]; invalidCount: number; listName: string;
};
type Row = { email: string; firstName: string; lastName: string; company: string };
type Destination = { listId: string; newList: string; source: string; updateExisting: boolean };
const emptyReport = (): ImportReport => ({ added: 0, updated: 0, unchanged: 0, duplicates: 0, suppressed: 0, invalid: [], invalidCount: 0, listName: "" });

/** Saves the contacts and puts them all in one list, an existing one or a new one by name, counting into the report. */
async function saveRows(workspaceId: string, good: Row[], to: Destination, report: ImportReport): Promise<Result> {
  if (to.listId && !uuidLike.safeParse(to.listId).success) return { fields: { listId: "Choose a list, or name a new one" } };
  return db.transaction(async (tx) => {
    let target: { id: string; name: string } | undefined;
    if (to.listId) {
      [target] = await tx.select({ id: lists.id, name: lists.name }).from(lists).where(and(eq(lists.workspaceId, workspaceId), eq(lists.id, to.listId)));
      if (!target) return { fields: { listId: "That list no longer exists. Choose another." } };
    } else {
      [target] = await tx.insert(lists).values({ workspaceId, name: to.newList }).onConflictDoUpdate({ target: [lists.workspaceId, lists.name], set: { name: to.newList } }).returning({ id: lists.id, name: lists.name });
    }
    report.listName = target.name;

    // Each row gets its own time, a millisecond apart, so contacts keep the order of the file: the Contacts page
    // shows them top to bottom in that order, and emails go out in that order too.
    const start = Date.now();
    for (let i = 0; i < good.length; i += 1000) {
      const chunk = good.slice(i, i + 1000).map((c, j) => ({ ...c, workspaceId, consentSource: to.source, createdAt: new Date(start + i + j) }));
      // xmax = 0 means the row was just inserted, not updated.
      const saved = to.updateExisting
        ? await tx.insert(contacts).values(chunk).onConflictDoUpdate({
          target: [contacts.workspaceId, contacts.email],
          set: {
            firstName: sql`case when excluded.first_name <> '' then excluded.first_name else ${contacts.firstName} end`,
            lastName: sql`case when excluded.last_name <> '' then excluded.last_name else ${contacts.lastName} end`,
            company: sql`case when excluded.company <> '' then excluded.company else ${contacts.company} end`,
            updatedAt: sql`now()`,
          },
        }).returning({ id: contacts.id, inserted: sql<boolean>`(xmax = 0)` })
        : await tx.insert(contacts).values(chunk).onConflictDoNothing({ target: [contacts.workspaceId, contacts.email] }).returning({ id: contacts.id, inserted: sql<boolean>`true` });
      for (const s of saved) s.inserted ? report.added++ : report.updated++;
      // Existing contacts that weren't updated still join the list.
      const existing = to.updateExisting ? [] : await tx.select({ id: contacts.id }).from(contacts)
        .where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.email, chunk.map((c) => c.email)), sql`${contacts.id} not in ${saved.length ? sql`(${sql.join(saved.map((s) => sql`${s.id}::uuid`), sql`, `)})` : sql`(null)`}`));
      report.unchanged += existing.length;
      const members = [...saved, ...existing].map((c) => ({ workspaceId, listId: target.id, contactId: c.id }));
      if (members.length) await tx.insert(listMembers).values(members).onConflictDoNothing();
      const [{ n }] = await tx.select({ n: count() }).from(suppressions).where(and(eq(suppressions.workspaceId, workspaceId), inArray(suppressions.email, chunk.map((c) => c.email))));
      report.suppressed += n;
    }
    return {};
  });
}

/* ---------- CSV import ---------- */

export async function importContacts(workspaceId: string, file: { name: string; size: number; text: () => Promise<string> } | null, form: Form): Promise<Result & { report?: ImportReport }> {
  const options = z.object({
    listId: z.string().catch(""),
    newList: z.string().trim().max(80, "Use 80 characters or fewer").catch(""),
    updateExisting: z.string().optional().transform((v) => v === "on"),
  }).safeParse(form);
  if (!options.success) return invalid(options.error);
  const { listId, newList, updateExisting } = options.data;

  if (!file || file.size === 0) return { fields: { file: "Choose a CSV file" } };
  if (file.size > MAX_IMPORT_BYTES) return { fields: { file: "This file is over 5 MB. Split it into smaller files." } };
  if (!/\.(csv|txt)$/i.test(file.name)) return { fields: { file: "Choose a .csv file. In Excel or Google Sheets, use Download or Save as CSV." } };
  if (listId && !uuidLike.safeParse(listId).success) return { fields: { listId: "Choose a list, or name a new one" } };

  // Only the email addresses are needed; a header row is optional.
  const rows = parseCsv(await file.text());
  const found = findColumns(rows, (v) => email.safeParse(v).success);
  if (!found) return { fields: { file: rows.length ? "We couldn’t find any email addresses in this file." : "This file is empty." } };
  const { map, start } = found;
  if (rows.length - start > MAX_IMPORT_ROWS) return { fields: { file: `This file has more than ${MAX_IMPORT_ROWS.toLocaleString("en-US")} contacts. Split it into smaller files.` } };
  if (rows.length <= start) return { fields: { file: "This file has column names but no contacts." } };

  const cell = (r: string[], i: number | undefined, max: number) => (i === undefined ? "" : (r[i] ?? "").trim().slice(0, max));
  const seen = new Set<string>();
  const good: Row[] = [];
  const report = emptyReport();
  rows.slice(start).forEach((r, i) => {
    const raw = cell(r, map.email, 300);
    const parsed = email.safeParse(raw);
    if (!parsed.success) {
      report.invalidCount++;
      if (report.invalid.length < 50) report.invalid.push({ row: start + i + 1, value: raw.slice(0, 80), reason: raw ? "Not a valid email address" : "Email is empty" });
      return;
    }
    if (seen.has(parsed.data)) { report.duplicates++; return; }
    seen.add(parsed.data);
    let firstName = cell(r, map.firstName, 60), lastName = cell(r, map.lastName, 60);
    if (!firstName && !lastName && map.name !== undefined) {
      const [first, ...rest] = cell(r, map.name, 121).split(/\s+/);
      firstName = first.slice(0, 60); lastName = rest.join(" ").slice(0, 60);
    }
    good.push({ email: parsed.data, firstName, lastName, company: cell(r, map.company, 120) });
  });
  if (!good.length) return { error: "No row in this file has a valid email address.", report };

  // With no list chosen or named, the list is named after the file.
  const fromFile = file.name.replace(/\.(csv|txt)$/i, "").trim().slice(0, 80) || DEFAULT_LIST;
  const saved = await saveRows(workspaceId, good, { listId, newList: newList || fromFile, source: `Imported from ${file.name}`.slice(0, 120), updateExisting }, report);
  return saved.fields || saved.error ? saved : { report, done: "Import finished." };
}

/* ---------- adding by hand ---------- */

/** Splits typed text at new lines, commas and semicolons, but not at a comma inside "quotes" or <brackets>. */
function entries(text: string) {
  const out: string[] = [];
  let part = "", quoted = false, angled = false;
  for (const c of text) {
    if (c === "\n" || c === "\r") { out.push(part); part = ""; quoted = angled = false; continue; }
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "<") angled = true;
    else if (!quoted && c === ">") angled = false;
    if (!quoted && !angled && (c === "," || c === ";")) { out.push(part); part = ""; }
    else part += c;
  }
  out.push(part);
  return out.map((p) => p.trim()).filter(Boolean);
}

/** "Asha Rao" or "Rao, Asha" as a mail app writes it before an address. */
function splitName(name: string) {
  let clean = name.replace(/["'()]/g, " ").trim();
  if (!clean || clean.includes("@")) return { firstName: "", lastName: "" };
  if (clean.includes(",")) { const [last, ...first] = clean.split(","); clean = `${first.join(" ")} ${last}`; }
  const [first = "", ...rest] = clean.split(/\s+/).filter(Boolean);
  return { firstName: first.slice(0, 60), lastName: rest.join(" ").slice(0, 60) };
}

/**
 * Reads addresses typed or pasted into a box: one per line, or separated by commas, semicolons or spaces.
 * "Asha Rao <asha@example.com>", as copied from a mail app, gives the name as well. Repeats are counted once.
 */
export function readAddresses(text: string) {
  const found: { email: string; firstName: string; lastName: string }[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let repeats = 0;
  for (const part of entries(text)) {
    const angle = part.match(/^([^<>]*)<([^<>]*)>$/);
    const at = part.split(/\s+/).filter((w) => w.includes("@"));
    // Words without an @ next to addresses, like a name or a company copied with them, are left out.
    const items = angle ? [{ raw: angle[2], name: angle[1] }] : at.length ? at.map((raw) => ({ raw, name: "" })) : [{ raw: part, name: "" }];
    for (const { raw, name } of items) {
      const parsed = email.safeParse(raw.trim().replace(/^mailto:/i, "").replace(/^["'(<[]+|["')>\].]+$/g, ""));
      if (!parsed.success) { invalid.push((items.length > 1 ? raw : part).slice(0, 200)); continue; }
      if (seen.has(parsed.data)) { repeats++; continue; }
      seen.add(parsed.data);
      found.push({ email: parsed.data, ...splitName(name) });
    }
  }
  return { found, invalid, repeats };
}

const many = (n: number, one: string, more: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;

/** What happened, short enough for the notice on the contacts page. */
function addedText(r: ImportReport, single: string) {
  const list = `“${r.listName}”`;
  const had = r.updated + r.unchanged;
  if (single) {
    const said = r.added ? `${single} was added to ${list}.` : r.updated ? `You already had ${single}. Its details were updated, and it’s in ${list} now.` : `You already had ${single}. It’s in ${list} now.`;
    return r.suppressed ? `${said} It’s on your unsubscribe list, so it won’t get email.` : said;
  }
  const parts = [
    r.added && `Added ${many(r.added, "new contact", "new contacts")} to ${list}.`,
    had && (r.added ? `${many(had, "contact", "contacts")} you already had ${had === 1 ? "is" : "are"} in it now.` : `${many(had, "contact", "contacts")} you already had ${had === 1 ? "is" : "are"} in ${list} now.`),
    r.suppressed && `${many(r.suppressed, "of them is", "of them are")} on your unsubscribe list.`,
  ];
  return parts.filter(Boolean).join(" ");
}

/**
 * Adds contacts by hand: only the email address is needed. Name and company are optional, and only used when one
 * address is added. Everyone goes into the chosen list, or a new list (by default "My contacts"), so campaigns can reach them.
 */
export async function addContacts(workspaceId: string, form: Form): Promise<Result> {
  const text = typeof form.emails === "string" ? form.emails : "";
  if (text.length > 1_000_000) return { fields: { emails: `That’s too much at once. Add up to ${MAX_TYPED.toLocaleString("en-US")} addresses, or import a CSV file.` } };
  const { found, invalid, repeats } = readAddresses(text);
  if (!found.length && !invalid.length) return { fields: { emails: "Enter at least one email address" } };
  if (found.length + invalid.length > MAX_TYPED) return { fields: { emails: `Add up to ${MAX_TYPED.toLocaleString("en-US")} addresses at a time, or import a CSV file.` } };
  const notValid = invalid.length
    ? `${invalid.length === 1 ? "This isn’t an email address" : "These aren’t email addresses"}: ${invalid.slice(0, 5).join(", ")}${invalid.length > 5 ? ` and ${invalid.length - 5} more` : ""}. Fix ${invalid.length === 1 ? "it" : "them"} and add again.`
    : "";
  if (!found.length) return { fields: { emails: notValid }, left: invalid.join("\n") };

  const extra = z.object({ firstName: short(60), lastName: short(60), company: short(120), listId: z.string().catch(""), newList: z.string().trim().max(80).catch("") }).parse(form);
  const rows: Row[] = found.map((f) => ({ ...f, company: "" }));
  const single = rows.length === 1 && !invalid.length && !repeats ? rows[0].email : "";
  // Details typed in the form are for one person; with several addresses they're ignored.
  const details = rows.length === 1 && Boolean(extra.firstName || extra.lastName || extra.company);
  if (details) Object.assign(rows[0], { firstName: extra.firstName || rows[0].firstName, lastName: extra.lastName || rows[0].lastName, company: extra.company });

  const report = emptyReport();
  report.duplicates = repeats;
  const saved = await saveRows(workspaceId, rows, { listId: extra.listId, newList: extra.newList || DEFAULT_LIST, source: "Added by hand", updateExisting: details }, report);
  if (saved.fields || saved.error) return saved;
  const done = addedText(report, single);
  return invalid.length ? { done, fields: { emails: notValid }, left: invalid.join("\n") } : { done };
}
