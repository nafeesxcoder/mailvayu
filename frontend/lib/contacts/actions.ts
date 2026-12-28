"use server";
import * as contacts from "@mailvanta/backend/contacts";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export type ActionState = contacts.Result & { values?: Record<string, string> };

/** Every action works only inside the signed-in user's own workspace, taken from the session, never from the form. */
async function run(where: string, form: FormData, work: (workspaceId: string, input: Record<string, unknown>) => Promise<ActionState>): Promise<ActionState> {
  const { workspace } = await requireUser();
  const input: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    const all = form.getAll(key).filter((v) => typeof v === "string");
    input[key] = all[0];
  }
  // Kept to fill the form in again.
  const values = Object.fromEntries(Object.entries(input).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v).slice(0, 300)]));
  try {
    const result = await work(workspace.id, input);
    revalidatePath("/contacts/suppressed");
    return result.done && !result.fields && !result.error ? result : { ...result, values };
  } catch (e) {
    unstable_rethrow(e);
    const err = e as { code?: string; cause?: { code?: string }; name?: string };
    console.error(`${where} failed:`, err.cause?.code ?? err.code ?? err.name ?? "unknown");
    return { error: "Something went wrong on our side. Please try again.", values };
  }
}

export async function blockEmail(_: ActionState, form: FormData) {
  return run("Block email", form, (ws, input) => contacts.suppress(ws, input.email, "manual"));
}

export async function unblockEmail(form: FormData) {
  await run("Unblock email", form, async (ws, input) => { await contacts.unsuppress(ws, input.email); return {}; });
  redirect("/contacts/suppressed");
}
