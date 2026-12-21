import "server-only";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const N = 2 ** 16, r = 8, p = 2, KEY_BYTES = 32;

function derive(password: string, salt: Buffer, n: number, rr: number, pp: number, length: number) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, length, { N: n, r: rr, p: pp, maxmem: 256 * n * rr }, (e, key) => (e ? reject(e) : resolve(key))));
}

/** The settings are stored with the hash, so they can be raised later without breaking old passwords. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, r, p, KEY_BYTES);
  return ["scrypt", N, r, p, salt.toString("base64"), key.toString("base64")].join("$");
}

// Checked when the email is unknown, so both cases take the same time.
const DUMMY = ["scrypt", N, r, p, randomBytes(16).toString("base64"), randomBytes(KEY_BYTES).toString("base64")].join("$");

export async function verifyPassword(password: string, stored: string | undefined) {
  const [, n, rr, pp, salt, hash] = (stored ?? DUMMY).split("$");
  const expected = Buffer.from(hash, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"), Number(n), Number(rr), Number(pp), expected.length);
  return timingSafeEqual(actual, expected) && stored !== undefined;
}

export const newToken = () => randomBytes(32).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
