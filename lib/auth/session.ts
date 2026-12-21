import "server-only";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { emailTokens, members, rateLimits, sessions, users, workspaces } from "@/lib/db/schema";
import { SESSION_COOKIE, cookieOptions } from "./cookie";
import { newToken, sha256 } from "./crypto";

const SESSION_DAYS = 30;

export async function createSession(userId: string) {
  const [membership] = await db.select({ workspaceId: members.workspaceId }).from(members)
    .where(eq(members.userId, userId)).orderBy(members.createdAt).limit(1);
  if (!membership) throw new Error("User has no workspace");

  await endSession(); // never leave the previous session on this browser alive
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, workspaceId: membership.workspaceId, expiresAt });
  (await cookies()).set(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return;
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.set(SESSION_COOKIE, "", { ...cookieOptions, maxAge: 0 });
}

/** The signed-in user and their workspace, or null. Checked against the database once per request. */
export const currentUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db.select({
    id: users.id, name: users.name, email: users.email, isPlatformAdmin: users.isPlatformAdmin,
    workspace: { id: workspaces.id, name: workspaces.name, status: workspaces.status }, role: members.role,
  }).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(workspaces, eq(workspaces.id, sessions.workspaceId))
    .innerJoin(members, and(eq(members.workspaceId, sessions.workspaceId), eq(members.userId, sessions.userId)))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, sql`now()`)));
  return row ?? null;
});

/** Call this in every app page and action. Layouts don't re-run on navigation, so a check there isn't enough. */
export async function requireUser() {
  return (await currentUser()) ?? redirect("/login");
}

/** Everyone else gets the normal 404 page, so /admin doesn't reveal that it exists. */
export async function requirePlatformAdmin() {
  const user = await requireUser();
  if (!user.isPlatformAdmin) notFound();
  return user;
}

export async function deleteExpired() {
  await db.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
  await db.delete(emailTokens).where(lt(emailTokens.expiresAt, sql`now()`));
  await db.delete(rateLimits).where(lt(rateLimits.resetAt, sql`now()`));
}
