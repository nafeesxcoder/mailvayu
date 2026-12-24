"use server";
import * as accounts from "@mailvanta/backend/accounts";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export type ActionState = accounts.Result & { values?: Record<string, string> };

/** Runs inside the signed-in user's workspace, taken from the session. The password is never echoed back. */
async function run(where: string, form: FormData, work: (workspaceId: string, input: Record<string, unknown>) => Promise<ActionState>): Promise<ActionState> {
  const { workspace } = await requireUser();
  const input = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
  const values = Object.fromEntries(Object.entries(input).filter(([k]) => k !== "password" && !k.startsWith("$")).map(([k, v]) => [k, String(v).slice(0, 300)]));
  try {
    const result = await work(workspace.id, input);
    revalidatePath("/accounts", "layout");
    revalidatePath("/dashboard");
    return { ...result, values };
  } catch (e) {
    unstable_rethrow(e);
    const err = e as { code?: string; cause?: { code?: string }; name?: string };
    console.error(`${where} failed:`, err.cause?.code ?? err.code ?? err.name ?? "unknown");
    return { error: "Something went wrong on our side. Please try again.", values };
  }
}

const done = (path: string, text: string) => redirect(`${path}?done=${encodeURIComponent(text)}`);

export async function saveAccount(_: ActionState, form: FormData) {
  const { name } = await requireUser();
  const result = await run("Save email ID", form, (ws, input) => accounts.saveAccount(ws, input, name));
  if (result.id && result.done) done("/accounts", result.done);
  return result;
}

export async function recheckAccount(_: ActionState, form: FormData) {
  return run("Check email ID", form, (ws, input) => accounts.recheckAccount(ws, input.id));
}

export async function sendTestEmail(_: ActionState, form: FormData) {
  return run("Send test email", form, (ws, input) => accounts.sendTestEmail(ws, input.id, input.to));
}

export async function pauseAccount(form: FormData) {
  const paused = form.get("paused") === "true";
  await run("Pause email ID", form, async (ws, input) => { await accounts.setPaused(ws, input.id, paused); return {}; });
  const id = form.get("id");
  redirect(typeof id === "string" && /^[\w-]+$/.test(id) ? `/accounts/${id}` : "/accounts");
}

export async function removeAccount(form: FormData) {
  let ok = false;
  await run("Remove email ID", form, async (ws, input) => { ok = await accounts.removeAccount(ws, input.id); return {}; });
  done("/accounts", ok ? "Email ID removed. Its saved password was deleted." : "That email ID was already removed.");
}
