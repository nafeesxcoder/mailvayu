import "server-only";
import { eq, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";
import { sha256 } from "./crypto";

const MINUTE = 60;
export const limits = {
  loginEmail: { max: 10, seconds: 15 * MINUTE },
  loginIp: { max: 50, seconds: 15 * MINUTE },
  registerIp: { max: 20, seconds: 60 * MINUTE },
  resetIp: { max: 20, seconds: 60 * MINUTE },
  mailTo: { max: 5, seconds: 60 * MINUTE },
};
type Limit = keyof typeof limits;

// Hashed so the table holds no readable emails or IP addresses.
const keyFor = (name: Limit, id: string) => `${name}:${sha256(id)}`;

/** Counts this attempt and returns false once the limit is passed. One statement, so parallel requests can't slip through. */
export async function allow(name: Limit, id: string) {
  const { max, seconds } = limits[name];
  const resetAt = sql`now() + make_interval(secs => ${seconds})`;
  const [row] = await db.insert(rateLimits).values({ key: keyFor(name, id), count: 1, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} < now() then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} < now() then ${resetAt} else ${rateLimits.resetAt} end`,
      },
    }).returning({ count: rateLimits.count });
  return row.count <= max;
}

export async function clearLimit(name: Limit, id: string) {
  await db.delete(rateLimits).where(eq(rateLimits.key, keyFor(name, id)));
}

/**
 * The last X-Forwarded-For entry is the one added by the proxy nearest to the app; earlier ones can be forged.
 * With no proxy in front, the whole header can be forged, which is why logins are also limited per email.
 */
export async function clientIp() {
  return (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}
