// Contacts, lists and the suppression list. Every function takes the caller's workspace id and
// only ever touches rows in that workspace.
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import * as z from "zod";
import { db } from "../db/index.ts";
import { contacts, listMembers, lists, suppressions } from "../db/schema.ts";
import { mapHeaders, parseCsv } from "./csv.ts";

export type Result = { error?: string; fields?: Record<string, string>; done?: string; id?: string };
type Form = Record<string, unknown>;

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));
const short = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer`).catch("");
const consent = z.string().trim().min(1, "Say how these people agreed to hear from you").max(120, "Use 120 characters or fewer");
const uuidLike = z.uuid();
const listName = z.string().trim().min(1, "Enter a list name").max(80, "Use 80 characters or fewer");

export const CONSENT_SOURCES = ["Existing customer", "Website signup form", "Event or meeting", "Asked in person", "Other"];
export const PAGE_SIZE = 50;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 50_000;

function invalid(error: z.ZodError): Result {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[String(issue.path[0])] ??= issue.message;
  return { fields };
}
const ids = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []).filter((x): x is string => uuidLike.safeParse(x).success);
const isUnique = (e: unknown) => (e as { cause?: { code?: string } }).cause?.code === "23505" || (e as { code?: string }).code === "23505";

/* ---------- reading ---------- */

export async function listContacts(workspaceId: string, opts: { q?: string; listId?: string; page?: number }) {
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const q = opts.q?.trim().slice(0, 100);
  const like = q && `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const where = and(
    eq(contacts.workspaceId, workspaceId),
    like ? or(ilike(contacts.email, like), ilike(contacts.firstName, like), ilike(contacts.lastName, like), ilike(contacts.company, like)) : undefined,
    opts.listId && uuidLike.safeParse(opts.listId).success
      ? inArray(contacts.id, db.select({ id: listMembers.contactId }).from(listMembers).where(and(eq(listMembers.workspaceId, workspaceId), eq(listMembers.listId, opts.listId))))
      : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    db.select({
      id: contacts.id, email: contacts.email, firstName: contacts.firstName, lastName: contacts.lastName, company: contacts.company,
      consentSource: contacts.consentSource, createdAt: contacts.createdAt, suppressed: suppressions.reason,
    }).from(contacts)
      .leftJoin(suppressions, and(eq(suppressions.workspaceId, contacts.workspaceId), eq(suppressions.email, contacts.email)))
      .where(where).orderBy(desc(contacts.createdAt), asc(contacts.email)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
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

export async function contactTotals(workspaceId: string) {
  const [[c], [s]] = await Promise.all([
    db.select({ n: count() }).from(contacts).where(eq(contacts.workspaceId, workspaceId)),
    db.select({ n: count() }).from(suppressions).where(eq(suppressions.workspaceId, workspaceId)),
  ]);
  return { contacts: c.n, suppressed: s.n };
}

/* ---------- contacts ---------- */

const contactSchema = z.object({ email, firstName: short(60), lastName: short(60), company: short(120), consentSource: consent });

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

/* ---------- CSV import ---------- */

export type ImportReport = {
  added: number; updated: number; unchanged: number; duplicates: number; suppressed: number;
  invalid: { row: number; value: string; reason: string }[]; invalidCount: number; listName: string;
};

export async function importContacts(workspaceId: string, file: { name: string; size: number; text: () => Promise<string> } | null, form: Form): Promise<Result & { report?: ImportReport }> {
  const options = z.object({
    consentSource: consent,
    listId: z.string().catch(""),
    newList: z.string().trim().max(80, "Use 80 characters or fewer").catch(""),
    updateExisting: z.string().optional().transform((v) => v === "on"),
  }).safeParse(form);
  if (!options.success) return invalid(options.error);
  const { consentSource, listId, newList, updateExisting } = options.data;

  if (!file || file.size === 0) return { fields: { file: "Choose a CSV file" } };
  if (file.size > MAX_IMPORT_BYTES) return { fields: { file: "This file is over 5 MB. Split it into smaller files." } };
  if (!/\.(csv|txt)$/i.test(file.name)) return { fields: { file: "Choose a .csv file. In Excel or Google Sheets, use Download or Save as CSV." } };
  if (!listId && !newList) return { fields: { listId: "Choose a list, or name a new one" } };
  if (listId && !uuidLike.safeParse(listId).success) return { fields: { listId: "Choose a list, or name a new one" } };

  const rows = parseCsv(await file.text());
  const map = rows.length ? mapHeaders(rows[0]) : null;
  if (!map) return { fields: { file: "We couldn’t find an “Email” column. Make sure the first row has column names." } };
  if (rows.length - 1 > MAX_IMPORT_ROWS) return { fields: { file: `This file has more than ${MAX_IMPORT_ROWS.toLocaleString("en-US")} contacts. Split it into smaller files.` } };
  if (rows.length < 2) return { fields: { file: "This file has column names but no contacts." } };

  const cell = (r: string[], i: number | undefined, max: number) => (i === undefined ? "" : (r[i] ?? "").trim().slice(0, max));
  const seen = new Set<string>();
  const good: { email: string; firstName: string; lastName: string; company: string }[] = [];
  const report: ImportReport = { added: 0, updated: 0, unchanged: 0, duplicates: 0, suppressed: 0, invalid: [], invalidCount: 0, listName: "" };
  rows.slice(1).forEach((r, i) => {
    const raw = cell(r, map.email, 300);
    const parsed = email.safeParse(raw);
    if (!parsed.success) {
      report.invalidCount++;
      if (report.invalid.length < 50) report.invalid.push({ row: i + 2, value: raw.slice(0, 80), reason: raw ? "Not a valid email address" : "Email is empty" });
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

  return db.transaction(async (tx) => {
    let target: { id: string; name: string } | undefined;
    if (listId) {
      [target] = await tx.select({ id: lists.id, name: lists.name }).from(lists).where(and(eq(lists.workspaceId, workspaceId), eq(lists.id, listId)));
      if (!target) return { fields: { listId: "That list no longer exists. Choose another." } };
    } else {
      [target] = await tx.insert(lists).values({ workspaceId, name: newList }).onConflictDoUpdate({ target: [lists.workspaceId, lists.name], set: { name: newList } }).returning({ id: lists.id, name: lists.name });
    }
    report.listName = target.name;

    for (let i = 0; i < good.length; i += 1000) {
      const chunk = good.slice(i, i + 1000).map((c) => ({ ...c, workspaceId, consentSource }));
      // xmax = 0 means the row was just inserted, not updated.
      const saved = updateExisting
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
      const existing = updateExisting ? [] : await tx.select({ id: contacts.id }).from(contacts)
        .where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.email, chunk.map((c) => c.email)), sql`${contacts.id} not in ${saved.length ? sql`(${sql.join(saved.map((s) => sql`${s.id}::uuid`), sql`, `)})` : sql`(null)`}`));
      report.unchanged += existing.length;
      const members = [...saved, ...existing].map((c) => ({ workspaceId, listId: target.id, contactId: c.id }));
      if (members.length) await tx.insert(listMembers).values(members).onConflictDoNothing();
      const [{ n }] = await tx.select({ n: count() }).from(suppressions).where(and(eq(suppressions.workspaceId, workspaceId), inArray(suppressions.email, chunk.map((c) => c.email))));
      report.suppressed += n;
    }
    return { report, done: "Import finished." };
  });
}
