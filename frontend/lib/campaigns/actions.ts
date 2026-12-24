"use server";
import * as campaigns from "@mailvanta/backend/campaigns";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export type ActionState = campaigns.Result & { files?: campaigns.FileInfo[] };

/** Runs inside the signed-in user's workspace, taken from the session. */
async function run(where: string, work: (workspaceId: string) => Promise<ActionState>): Promise<ActionState> {
  const { workspace } = await requireUser();
  try {
    const result = await work(workspace.id);
    revalidatePath("/campaigns", "layout");
    revalidatePath("/dashboard");
    return result;
  } catch (e) {
    unstable_rethrow(e);
    const err = e as { code?: string; cause?: { code?: string }; name?: string };
    console.error(`${where} failed:`, err.cause?.code ?? err.code ?? err.name ?? "unknown");
    return { error: "Something went wrong on our side. Please try again." };
  }
}

export async function saveCampaign(id: string | null, draft: campaigns.Draft) {
  return run("Save campaign", (ws) => campaigns.saveDraft(ws, id, draft));
}

/** Saves the latest edits, then sends now (when is null) or schedules. */
export async function launchCampaign(id: string | null, draft: campaigns.Draft, when: string | null) {
  return run("Launch campaign", async (ws) => {
    const saved = await campaigns.saveDraft(ws, id, draft);
    if (!saved.id) return saved;
    const result = await campaigns.launch(ws, saved.id, when);
    return { ...result, id: saved.id };
  });
}

export async function testCampaign(id: string | null, draft: campaigns.Draft, to: string) {
  return run("Test campaign", async (ws) => {
    const saved = await campaigns.saveDraft(ws, id, draft);
    if (!saved.id) return saved;
    return { ...(await campaigns.sendTest(ws, saved.id, to)), id: saved.id };
  });
}

/**
 * Attaches files to a campaign. A new campaign is saved as a draft first, so the files have one to belong to.
 * Everything comes in one form: the campaign id (when saved), the draft as JSON, and the files.
 */
export async function attachCampaignFiles(form: FormData) {
  const id = String(form.get("id") ?? "") || null;
  let draft: unknown = {};
  try { draft = JSON.parse(String(form.get("draft") ?? "{}")); } catch { /* an empty draft is saved */ }
  return run("Attach files", async (ws) => {
    const saved: ActionState = id ? { id } : await campaigns.saveDraft(ws, null, draft);
    if (!saved.id) return saved;
    return { ...(await campaigns.addCampaignFiles(ws, saved.id, form.getAll("files"))), id: saved.id };
  });
}

export async function removeCampaignFile(id: string, fileId: string) {
  return run("Remove file", (ws) => campaigns.removeCampaignFile(ws, id, fileId));
}

export async function changeCampaign(form: FormData) {
  const id = String(form.get("id") ?? "");
  const action = String(form.get("action") ?? "");
  if (!["pause", "resume", "cancel", "unschedule"].includes(action)) redirect("/campaigns");
  const result = await run("Change campaign", (ws) => campaigns.changeStatus(ws, id, action as "pause"));
  const text = result.error ?? result.done ?? "";
  redirect(/^[\w-]+$/.test(id) ? `/campaigns/${id}?done=${encodeURIComponent(text)}` : "/campaigns");
}

/** "Send again": copies a campaign into a new draft and opens it to edit. */
export async function copyCampaign(form: FormData) {
  const result = await run("Copy campaign", (ws) => campaigns.copyCampaign(ws, form.get("id")));
  if (result.id) redirect(`/campaigns/${result.id}?done=${encodeURIComponent(result.done ?? "")}`);
  redirect(`/campaigns?done=${encodeURIComponent(result.error ?? "This campaign no longer exists.")}`);
}

export async function deleteCampaign(form: FormData) {
  let ok = false;
  await run("Delete campaign", async (ws) => { ok = await campaigns.deleteCampaign(ws, form.get("id")); return {}; });
  redirect(`/campaigns?done=${encodeURIComponent(ok ? "Campaign deleted." : "Only drafts and finished campaigns can be deleted.")}`);
}

export async function saveSettings(_: ActionState & { values?: Record<string, string> }, form: FormData): Promise<ActionState & { values?: Record<string, string> }> {
  const user = await requireUser();
  const input = { name: String(form.get("name") ?? ""), postalAddress: String(form.get("postalAddress") ?? "") };
  if (user.role === "member") return { error: "Only the workspace owner or an admin can change settings.", values: input };
  const result = await run("Save settings", (ws) => campaigns.saveSettings(ws, input));
  revalidatePath("/", "layout");
  return { ...result, values: input };
}
