import { saveOAuthAccount } from "@mailvanta/backend/accounts";
import { finish, type OAuthProvider } from "@mailvanta/backend/oauth";
import { cookies } from "next/headers";
import { currentUser } from "@/lib/auth/session";

const COOKIE = "mailvanta_oauth";
const back = (request: Request, path: string) => new Response(null, { status: 303, headers: { Location: new URL(path, request.url).href, "Set-Cookie": `${COOKIE}=; Path=/api/oauth; Max-Age=0; HttpOnly; SameSite=Lax` } });

/** Google or Microsoft sends the person back here after they allow access. */
export async function GET(request: Request, ctx: RouteContext<"/api/oauth/[provider]/callback">) {
  const { provider } = await ctx.params;
  const params = new URL(request.url).searchParams;
  const fail = (text: string) => back(request, `/accounts/new?error=${encodeURIComponent(text)}`);
  if (params.get("error")) return fail(params.get("error") === "access_denied" ? "Sign-in was cancelled, so nothing was connected." : "The provider refused the sign-in.");

  const raw = (await cookies()).get(COOKIE)?.value;
  let saved: { state: string; verifier: string; provider: string; workspaceId: string; userId: string } | null = null;
  try { saved = raw ? JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) : null; } catch { saved = null; }
  const user = await currentUser();
  // The state must match what this browser started, for the same person and workspace; otherwise it may be forged.
  if (!saved || !user || saved.state !== params.get("state") || saved.provider !== provider || saved.userId !== user.id || saved.workspaceId !== user.workspace.id) {
    return fail("This sign-in expired or didn’t start here. Try again.");
  }
  try {
    const { email, refreshToken } = await finish(provider as OAuthProvider, params.get("code") ?? "", saved.verifier);
    const r = await saveOAuthAccount(user.workspace.id, provider as OAuthProvider, { email, refreshToken, fromName: user.name });
    return r.error ? fail(r.error) : back(request, `/accounts?done=${encodeURIComponent(r.done ?? "Connected.")}`);
  } catch (e) {
    console.error("OAuth sign-in failed:", (e as { code?: string }).code ?? (e as Error).name);
    return fail("Sign-in didn’t finish. Try again.");
  }
}
