import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { emailTokens, members, rateLimits, sessions, users, workspaces } from "../db/schema.ts";
import { newToken, sha256 } from "./crypto.ts";

const SESSION_DAYS = 30;

/** One account, one device: starting a session ends every other session of this user. */
export async function createSession(userId: string) {
  const [membership] = await db.select({ workspaceId: members.workspaceId }).from(members)
    .where(eq(members.userId, userId)).orderBy(members.createdAt).limit(1);
  if (!membership) throw new Error("User has no workspace");
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.transaction(async (tx) => {
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.insert(sessions).values({ tokenHash: sha256(token), userId, workspaceId: membership.workspaceId, expiresAt });
    await tx.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  });
  return { token, expiresAt };
}

export async function endSession(token: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

/** The user and workspace behind a session token, or null if it is unknown or expired. */
export async function userForSession(token: string) {
  const [row] = await db.select({
    id: users.id, name: users.name, email: users.email, isPlatformAdmin: users.isPlatformAdmin,
    workspace: { id: workspaces.id, name: workspaces.name, status: workspaces.status, pausedReason: workspaces.pausedReason, plan: workspaces.plan, billingStatus: workspaces.billingStatus, trialEndsAt: workspaces.trialEndsAt }, role: members.role,
  }).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(workspaces, eq(workspaces.id, sessions.workspaceId))
    .innerJoin(members, and(eq(members.workspaceId, sessions.workspaceId), eq(members.userId, sessions.userId)))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, sql`now()`), isNull(users.disabledAt)));
  return row ?? null;
}

export async function deleteExpired() {
  await db.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
  await db.delete(emailTokens).where(lt(emailTokens.expiresAt, sql`now()`));
  await db.delete(rateLimits).where(lt(rateLimits.resetAt, sql`now()`));
}
