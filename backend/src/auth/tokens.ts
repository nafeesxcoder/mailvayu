import { randomInt } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { emailTokens } from "../db/schema.ts";
import { sha256 } from "./crypto.ts";

type Purpose = (typeof emailTokens.$inferSelect)["purpose"];
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/**
 * Codes are short, so the user id goes into the hash: two people can hold the same code without clashing.
 * Reset codes get their own prefix so a sign-up code and a reset code with the same digits can't collide.
 */
const codeHash = (userId: string, code: string, purpose: Purpose) => sha256(`${purpose === "verify_email" ? "code" : "reset"}:${userId}:${code}`);
const CODE_MINUTES = 15;

/** A new 6-digit code for sign-up or password reset. The earlier code of that kind stops working. */
export async function issueCode(userId: string, purpose: Purpose = "verify_email") {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.transaction(async (tx) => {
    await tx.delete(emailTokens).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)));
    await tx.insert(emailTokens).values({ tokenHash: codeHash(userId, code, purpose), userId, purpose, expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) });
  });
  return code;
}

/** Deletes the code if it is right and still valid. Guesses are limited by the caller with a rate limit. */
export async function consumeCode(tx: Tx, userId: string, code: string, purpose: Purpose = "verify_email") {
  if (!/^\d{6}$/.test(code)) return false;
  const [row] = await tx.delete(emailTokens)
    .where(and(eq(emailTokens.tokenHash, codeHash(userId, code, purpose)), eq(emailTokens.purpose, purpose), gt(emailTokens.expiresAt, sql`now()`)))
    .returning({ userId: emailTokens.userId });
  return Boolean(row);
}
