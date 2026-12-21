"use server";
import * as teamApi from "@mailvanta/backend/team";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { SESSION_COOKIE } from "@/lib/auth/cookie";
import { currentUser, requireUser } from "@/lib/auth/session";

export type TeamState = teamApi.Result & { values?: { email?: string; role?: string } };

async function actor(): Promise<teamApi.Actor> {
  const u = await requireUser();
  return { id: u.id, email: u.email, name: u.name, workspace: { id: u.workspace.id, name: u.workspace.name }, role: u.role };
}
function failure(e: unknown) {
  unstable_rethrow(e);
  const err = e as { code?: string; cause?: { code?: string }; name?: string };
  console.error("Team action failed:", err.cause?.code ?? err.code ?? err.name ?? "unknown");
  return "Something went wrong on our side. Please try again.";
}
const back = (text: string) => redirect(`/team?done=${encodeURIComponent(text)}`);

export async function invite(_: TeamState, form: FormData): Promise<TeamState> {
  const values = { email: String(form.get("email") ?? "").slice(0, 254), role: String(form.get("role") ?? "member") };
  try {
    const r = await teamApi.invite(await actor(), values);
    revalidatePath("/team");
    return r.done ? r : { ...r, values };
  } catch (e) {
    return { error: failure(e), values };
  }
}

async function act(work: (a: teamApi.Actor) => Promise<teamApi.Result>) {
  let text: string;
  try { const r = await work(await actor()); text = r.error ?? r.done ?? ""; } catch (e) { text = failure(e); }
  revalidatePath("/", "layout");
  back(text);
}
export async function revokeInvite(form: FormData) { await act((a) => teamApi.revokeInvite(a, form.get("id"))); }
export async function changeRole(form: FormData) { await act((a) => teamApi.changeRole(a, form.get("userId"), form.get("role"))); }
export async function removeMember(form: FormData) { await act((a) => teamApi.removeMember(a, form.get("userId"))); }

export async function leaveWorkspace() {
  const a = await actor();
  let r: teamApi.Result;
  try { r = await teamApi.leave(a); } catch (e) { r = { error: failure(e) }; }
  if (r.error) back(r.error);
  // The session pointed at the workspace just left; move it to another one.
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  const [next] = await teamApi.myWorkspaces(a.id);
  if (next) await teamApi.switchWorkspace(token, a.id, next.id);
  redirect(`/dashboard`);
}

export async function switchWorkspace(form: FormData) {
  const user = await requireUser();
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  await teamApi.switchWorkspace(token, user.id, form.get("workspaceId"));
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function acceptInvite(form: FormData) {
  const user = await currentUser();
  const token = String(form.get("token") ?? "");
  if (!user) redirect(`/login?next=${encodeURIComponent(`/invite?token=${token}`)}`);
  const r = await teamApi.accept(user, token);
  if (r.error) redirect(`/invite?token=${encodeURIComponent(token)}&error=${encodeURIComponent(r.error)}`);
  await teamApi.switchWorkspace((await cookies()).get(SESSION_COOKIE)?.value ?? "", user.id, r.workspaceId);
  revalidatePath("/", "layout");
  redirect(`/dashboard`);
}
