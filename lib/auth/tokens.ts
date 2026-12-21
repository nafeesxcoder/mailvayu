import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailTokens } from "@/lib/db/schema";
import { newToken, sha256 } from "./crypto";

type Purpose = (typeof emailTokens.$inferSelect)["purpose"];
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const HOURS: Record<Purpose, number> = { verify_email: 24, reset_password: 1 };

/** Creates a new one-time token. Earlier links for the same purpose stop working. */
export async function issueToken(userId: string, purpose: Purpose) {
  const token = newToken();
  await db.transaction(async (tx) => {
    await tx.delete(emailTokens).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)));
    await tx.insert(emailTokens).values({ tokenHash: sha256(token), userId, purpose, expiresAt: new Date(Date.now() + HOURS[purpose] * 3_600_000) });
  });
  return token;
}

/** Deletes the token and returns its user. Two requests with the same link can't both succeed. */
export async function consumeToken(tx: Tx, token: string, purpose: Purpose) {
  const [row] = await tx.delete(emailTokens)
    .where(and(eq(emailTokens.tokenHash, sha256(token)), eq(emailTokens.purpose, purpose), gt(emailTokens.expiresAt, sql`now()`)))
    .returning({ userId: emailTokens.userId });
  return row?.userId;
}
