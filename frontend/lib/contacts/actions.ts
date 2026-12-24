"use server";
import * as contacts from "@mailvanta/backend/contacts";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export type ActionState = contacts.Result & { report?: contacts.ImportReport; values?: Record<string, string> };

/** Every action works only inside the signed-in user's own workspace, taken from the session, never from the form. */
async function run(where: string, form: FormData, work: (workspaceId: string, input: Record<string, unknown>) => Promise<ActionState>): Promise<ActionState> {
  const { workspace } = await requireUser();
  const input: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    const all = form.getAll(key).filter((v) => typeof v === "string");
    input[key] = key === "lists" || key === "ids" ? all : all[0];
  }
  // Kept to fill the form in again. The box of pasted addresses is kept whole, so nothing typed is lost.
  const values = Object.fromEntries(Object.entries(input).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v).slice(0, k === "emails" ? 1_000_000 : 300)]));
  try {
    const result = await work(workspace.id, input);
    revalidatePath("/contacts", "layout");
    return result.done && !result.fields && !result.error ? result : { ...result, values };
  } catch (e) {
    unstable_rethrow(e);
    const err = e as { code?: string; cause?: { code?: string }; name?: string };
    console.error(`${where} failed:`, err.cause?.code ?? err.code ?? err.name ?? "unknown");
    return { error: "Something went wrong on our side. Please try again.", values };
  }
}

const done = (path: string, text: string) => redirect(`${path}?done=${encodeURIComponent(text)}`);

export async function saveContact(_: ActionState, form: FormData) {
  const result = await run("Save contact", form, contacts.saveContact);
  if (result.id && result.done) done("/contacts", result.done);
  return result;
}

/** Adds one or many typed or pasted addresses. Entries that weren't addresses stay in the box to be fixed. */
export async function addContacts(_: ActionState, form: FormData) {
  const result = await run("Add contacts", form, contacts.addContacts);
  if (result.done && !result.fields && !result.error) done("/contacts", result.done);
  return result.left === undefined ? result : { ...result, values: { ...result.values, emails: result.left } };
}

/** Deletes the ticked contacts, or with `all`, every contact the page's search and list choose, on all pages. */
export async function deleteContacts(form: FormData) {
  let n = 0;
  const result = await run("Delete contacts", form, async (ws, input) => {
    n = input.all === "1" ? await contacts.deleteMatching(ws, { q: input.q, listId: input.list }) : await contacts.deleteContacts(ws, input.ids);
    return {};
  });
  if (result.error) done("/contacts", result.error);
  done("/contacts", n === 1 ? "Contact deleted." : n ? `${n.toLocaleString("en-US")} contacts deleted.` : "Select contacts to delete first.");
}

export async function importContacts(_: ActionState, form: FormData) {
  const file = form.get("file");
  return run("Import contacts", form, (ws, input) => contacts.importContacts(ws, file instanceof File ? file : null, input));
}

export async function createList(_: ActionState, form: FormData) {
  return run("Create list", form, contacts.createList);
}

export async function renameList(_: ActionState, form: FormData) {
  return run("Rename list", form, contacts.renameList);
}

export async function deleteList(form: FormData) {
  await run("Delete list", form, async (ws, input) => { await contacts.deleteList(ws, input.id); return {}; });
  done("/contacts/lists", "List deleted. Its contacts are still in Contacts.");
}

export async function blockEmail(_: ActionState, form: FormData) {
  return run("Block email", form, (ws, input) => contacts.suppress(ws, input.email, "manual"));
}

/** For a plain form with no state, such as the button on a contact's page. */
export async function blockContact(form: FormData) {
  await run("Block email", form, (ws, input) => contacts.suppress(ws, input.email, "manual"));
  const back = form.get("back");
  redirect(typeof back === "string" && /^\/contacts\/[\w-]+$/.test(back) ? back : "/contacts");
}

export async function unblockEmail(form: FormData) {
  await run("Unblock email", form, async (ws, input) => { await contacts.unsuppress(ws, input.email); return {}; });
  const back = form.get("back");
  redirect(typeof back === "string" && /^\/contacts\/[\w-]+$/.test(back) ? back : "/contacts/suppressed");
}
