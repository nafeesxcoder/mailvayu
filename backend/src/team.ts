// Team: inviting people, roles, removing members, and moving between workspaces.
// Owners and admins manage the team. There is exactly one owner, who can't be removed or demoted here.
import { and, asc, eq, gt, ne, sql } from "drizzle-orm";
import * as z from "zod";
import { allow } from "./auth/rate-limit.ts";
import { newToken, sha256 } from "./auth/crypto.ts";
import { db } from "./db/index.ts";
import { invites, members, sessions, users, workspaces } from "./db/schema.ts";
import { appUrl, sendAccountMail } from "./mail.ts";

export type Actor = { id: string; email: string; name: string; workspace: { id: string; name: string }; role: "owner" | "admin" | "member" };
export type Result = { error?: string; done?: string; fields?: Record<string, string> };

const INVITE_DAYS = 7;
const manager = (a: Actor) => a.role === "owner" || a.role === "admin";
const ok = (v: unknown): v is string => z.uuid().safeParse(v).success;

export async function team(workspaceId: string) {
  const [people, pending] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email, role: members.role, joinedAt: members.createdAt })
      .from(members).innerJoin(users, eq(users.id, members.userId)).where(eq(members.workspaceId, workspaceId)).orderBy(asc(members.createdAt)),
    db.select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt, createdAt: invites.createdAt })
      .from(invites).where(and(eq(invites.workspaceId, workspaceId), gt(invites.expiresAt, sql`now()`))).orderBy(asc(invites.createdAt)),
  ]);
  return { people, pending };
}

export async function invite(actor: Actor, input: Record<string, unknown>): Promise<Result> {
  if (!manager(actor)) return { error: "Only the workspace owner or an admin can invite people." };
  const parsed = z.object({
    email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address")),
    role: z.enum(["admin", "member"]).catch("member"),
  }).safeParse(input);
  if (!parsed.success) return { fields: { email: parsed.error.issues[0].message } };
  const { email, role } = parsed.data;
  if (role === "admin" && actor.role !== "owner") return { error: "Only the owner can invite admins." };
  const [already] = await db.select({ id: users.id }).from(members).innerJoin(users, eq(users.id, members.userId)).where(and(eq(members.workspaceId, actor.workspace.id), eq(users.email, email)));
  if (already) return { fields: { email: "This person is already in the workspace." } };
  if (!(await allow("mailTo", email)) || !(await allow("registerIp", `invite:${actor.workspace.id}`))) return { error: "Too many invitations. Wait a while, then try again." };

  const token = newToken();
  await db.insert(invites).values({ workspaceId: actor.workspace.id, email, role, tokenHash: sha256(token), invitedBy: actor.id, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) })
    .onConflictDoUpdate({ target: [invites.workspaceId, invites.email], set: { role, tokenHash: sha256(token), invitedBy: actor.id, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000), createdAt: new Date() } });
  await sendAccountMail({
    to: email, subject: `${actor.name} invited you to ${actor.workspace.name} on MailVanta`, button: "Join the workspace", url: appUrl(`/invite?token=${token}`),
    text: `${actor.name} (${actor.email}) invited you to work together in ${actor.workspace.name} on MailVanta.`,
    after: `The link works for ${INVITE_DAYS} days. Log in or create a MailVanta account with ${email} to join. If you weren’t expecting this, ignore this email.`,
  });
  return { done: `Invitation sent to ${email}.` };
}

export async function revokeInvite(actor: Actor, id: unknown): Promise<Result> {
  if (!manager(actor)) return { error: "Only the workspace owner or an admin can cancel invitations." };
  if (!ok(id)) return { error: "That invitation no longer exists." };
  const gone = await db.delete(invites).where(and(eq(invites.workspaceId, actor.workspace.id), eq(invites.id, id))).returning({ email: invites.email });
  return gone.length ? { done: `Invitation for ${gone[0].email} cancelled.` } : { error: "That invitation no longer exists." };
}

export async function changeRole(actor: Actor, userId: unknown, role: unknown): Promise<Result> {
  if (actor.role !== "owner") return { error: "Only the owner can change roles." };
  const r = z.enum(["admin", "member"]).safeParse(role);
  if (!ok(userId) || !r.success) return { error: "Choose a role." };
  const [row] = await db.update(members).set({ role: r.data }).where(and(eq(members.workspaceId, actor.workspace.id), eq(members.userId, userId), ne(members.role, "owner"))).returning({ userId: members.userId });
  return row ? { done: "Role changed." } : { error: "That person isn’t a member, or is the owner." };
}

/** Removing someone ends their sessions in this workspace at once (the sessions table cascades from members). */
export async function removeMember(actor: Actor, userId: unknown): Promise<Result> {
  if (!manager(actor)) return { error: "Only the workspace owner or an admin can remove people." };
  if (!ok(userId) || userId === actor.id) return { error: "Use “Leave workspace” to remove yourself." };
  const [target] = await db.select({ role: members.role }).from(members).where(and(eq(members.workspaceId, actor.workspace.id), eq(members.userId, userId)));
  if (!target) return { error: "That person isn’t a member." };
  if (target.role === "owner") return { error: "The owner can’t be removed." };
  if (target.role === "admin" && actor.role !== "owner") return { error: "Only the owner can remove an admin." };
  const [person] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  await db.delete(members).where(and(eq(members.workspaceId, actor.workspace.id), eq(members.userId, userId)));
  return { done: `${person?.email ?? "They"} no longer has access.` };
}

/** Leaves the current workspace. The owner can't leave, and nobody can leave their only workspace. */
export async function leave(actor: Actor): Promise<Result> {
  if (actor.role === "owner") return { error: "The owner can’t leave. Ask MailVanta support to transfer ownership." };
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(members).where(eq(members.userId, actor.id));
  if (n < 2) return { error: "This is your only workspace, so you can’t leave it." };
  await db.delete(members).where(and(eq(members.workspaceId, actor.workspace.id), eq(members.userId, actor.id)));
  return { done: `You left ${actor.workspace.name}.` };
}

/** What the invite page shows, without accepting. */
export async function inviteInfo(token: string) {
  if (!token || token.length > 100) return null;
  const [row] = await db.select({ id: invites.id, email: invites.email, role: invites.role, workspace: workspaces.name, workspaceId: invites.workspaceId })
    .from(invites).innerJoin(workspaces, eq(workspaces.id, invites.workspaceId))
    .where(and(eq(invites.tokenHash, sha256(token)), gt(invites.expiresAt, sql`now()`)));
  return row ?? null;
}

/** Joins the workspace when the signed-in person's email matches the invitation. Returns the workspace id. */
export async function accept(user: { id: string; email: string }, token: string): Promise<Result & { workspaceId?: string }> {
  const info = await inviteInfo(token);
  if (!info) return { error: "This invitation has expired or was cancelled. Ask for a new one." };
  if (info.email !== user.email.toLowerCase()) return { error: `This invitation is for ${info.email}. Log in with that email to accept it.` };
  await db.transaction(async (tx) => {
    await tx.insert(members).values({ workspaceId: info.workspaceId, userId: user.id, role: info.role }).onConflictDoNothing();
    await tx.delete(invites).where(eq(invites.id, info.id));
  });
  return { done: `You joined ${info.workspace}.`, workspaceId: info.workspaceId };
}

/** Every workspace the user belongs to, for the switcher. */
export async function myWorkspaces(userId: string) {
  return db.select({ id: workspaces.id, name: workspaces.name, role: members.role }).from(members)
    .innerJoin(workspaces, eq(workspaces.id, members.workspaceId)).where(eq(members.userId, userId)).orderBy(asc(workspaces.name));
}

/** Points the current session at another workspace the user belongs to. */
export async function switchWorkspace(sessionToken: string, userId: string, workspaceId: unknown) {
  if (!ok(workspaceId)) return false;
  const [m] = await db.select({ w: members.workspaceId }).from(members).where(and(eq(members.userId, userId), eq(members.workspaceId, workspaceId)));
  if (!m) return false;
  const rows = await db.update(sessions).set({ workspaceId }).where(and(eq(sessions.tokenHash, sha256(sessionToken)), eq(sessions.userId, userId))).returning({ t: sessions.tokenHash });
  return rows.length > 0;
}
