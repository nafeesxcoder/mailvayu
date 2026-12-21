import { and, count, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "./db/index.ts";
import { members, users, workspaces } from "./db/schema.ts";

/** Reads across every workspace, so it checks the caller itself instead of trusting the page. */
export async function adminOverview(viewer: { isPlatformAdmin: boolean }) {
  if (!viewer.isPlatformAdmin) throw new Error("Platform admins only");
  const seats = db.select({ workspaceId: members.workspaceId, seats: count().as("seats") }).from(members).groupBy(members.workspaceId).as("seats");
  const [rows, [w], [paused], [u], [verified]] = await Promise.all([
    db.select({ id: workspaces.id, name: workspaces.name, status: workspaces.status, plan: workspaces.plan, createdAt: workspaces.createdAt, owner: users.email, seats: seats.seats })
      .from(workspaces)
      .leftJoin(seats, eq(seats.workspaceId, workspaces.id))
      .leftJoin(members, and(eq(members.workspaceId, workspaces.id), eq(members.role, "owner")))
      .leftJoin(users, eq(users.id, members.userId))
      .orderBy(desc(workspaces.createdAt)).limit(100),
    db.select({ n: count() }).from(workspaces),
    db.select({ n: count() }).from(workspaces).where(eq(workspaces.status, "paused")),
    db.select({ n: count() }).from(users),
    db.select({ n: count() }).from(users).where(isNotNull(users.emailVerifiedAt)),
  ]);
  return { rows, totals: { workspaces: w.n, paused: paused.n, users: u.n, verified: verified.n } };
}
