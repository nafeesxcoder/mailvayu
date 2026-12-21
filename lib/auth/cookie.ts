const secure = process.env.NODE_ENV === "production";

// The __Host- prefix makes browsers insist on Secure, Path=/ and no Domain.
export const SESSION_COOKIE = secure ? "__Host-mailvanta_session" : "mailvanta_session";
export const cookieOptions = { httpOnly: true, secure, sameSite: "lax", path: "/" } as const;
