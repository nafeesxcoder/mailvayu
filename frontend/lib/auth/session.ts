import "server-only";
import * as auth from "@mailvanta/backend/auth";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { SESSION_COOKIE, cookieOptions } from "./cookie";

export async function startSession({ token, expiresAt }: { token: string; expiresAt: Date }) {
  await endSession(); // never leave the previous session on this browser alive
  (await cookies()).set(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return;
  await auth.endSession(token);
  jar.set(SESSION_COOKIE, "", { ...cookieOptions, maxAge: 0 });
}

/** The signed-in user and their workspace, or null. Checked against the database once per request. */
export const currentUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? auth.userForSession(token) : null;
});

/** Where a logged-in person starts: the admin panel for the owner, their workspace for everyone else. */
export const homeFor = (user: { isPlatformAdmin: boolean }) => (user.isPlatformAdmin ? "/admin" : "/dashboard");

/** Call this in every app page and action. Layouts don't re-run on navigation, so a check there isn't enough. */
export async function requireUser() {
  const user = await currentUser();
  if (user) return user;
  // A cookie with no live session usually means this account logged in somewhere else.
  redirect((await cookies()).has(SESSION_COOKIE) ? "/login?ended=1" : "/login");
}

/** Everyone else gets the normal 404 page, so /admin doesn't reveal that it exists. */
export async function requirePlatformAdmin() {
  const user = await requireUser();
  if (!user.isPlatformAdmin) notFound();
  return user;
}
