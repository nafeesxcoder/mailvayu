import { randomInt } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { emailTokens } from "../db/schema.ts";
import { newToken, sha256 } from "./crypto.ts";

type Purpose = (typeof emailTokens.$inferSelect)["purpose"];
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const MINUTES: Record<Purpose, number> = { verify_email: 15, reset_password: 60 };

/** Creates a new one-time token. Earlier links for the same purpose stop working. */
export async function issueToken(userId: string, purpose: Purpose) {
  const token = newToken();
  await db.transaction(async (tx) => {
    await tx.delete(emailTokens).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)));
    await tx.insert(emailTokens).values({ tokenHash: sha256(token), userId, purpose, expiresAt: new Date(Date.now() + MINUTES[purpose] * 60_000) });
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

/** Codes are short, so the user id goes into the hash: two people can hold the same code without clashing. */
const codeHash = (userId: string, code: string) => sha256(`code:${userId}:${code}`);

/** A new 6-digit sign-up code. The earlier code for this user stops working. */
export async function issueCode(userId: string) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.transaction(async (tx) => {
    await tx.delete(emailTokens).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, "verify_email")));
    await tx.insert(emailTokens).values({ tokenHash: codeHash(userId, code), userId, purpose: "verify_email", expiresAt: new Date(Date.now() + MINUTES.verify_email * 60_000) });
  });
  return code;
}

/** Deletes the code if it is right and still valid. Guesses are limited by the caller (verifyCode rate limit). */
export async function consumeCode(tx: Tx, userId: string, code: string) {
  if (!/^\d{6}$/.test(code)) return false;
  const [row] = await tx.delete(emailTokens)
    .where(and(eq(emailTokens.tokenHash, codeHash(userId, code)), eq(emailTokens.purpose, "verify_email"), gt(emailTokens.expiresAt, sql`now()`)))
    .returning({ userId: emailTokens.userId });
  return Boolean(row);
}
