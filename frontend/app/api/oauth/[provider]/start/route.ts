import { begin, oauthConfigured, type OAuthProvider } from "@mailvanta/backend/oauth";
import { currentUser } from "@/lib/auth/session";

const COOKIE = "mailvanta_oauth";

/** Starts "Sign in with Google / Microsoft" for connecting an email ID. */
export async function GET(request: Request, ctx: RouteContext<"/api/oauth/[provider]/start">) {
  const { provider } = await ctx.params;
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login", request.url), 303);
  if (provider !== "google" && provider !== "microsoft") return new Response("Unknown provider", { status: 404 });
  if (!oauthConfigured(provider)) return Response.redirect(new URL(`/accounts/new?error=${encodeURIComponent("Sign-in with this provider isn’t set up yet. Use an App Password instead.")}`, request.url), 303);
  const hint = new URL(request.url).searchParams.get("hint") ?? undefined;
  const { url, state, verifier } = begin(provider as OAuthProvider, hint?.slice(0, 254));
  // The state and verifier live in a short httpOnly cookie, tied to this browser and this workspace.
  const value = Buffer.from(JSON.stringify({ state, verifier, provider, workspaceId: user.workspace.id, userId: user.id })).toString("base64url");
  const secure = process.env.NODE_ENV === "production";
  return new Response(null, { status: 303, headers: { Location: url, "Set-Cookie": `${COOKIE}=${value}; Path=/api/oauth; Max-Age=600; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}` } });
}
