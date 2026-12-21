import { unsubscribe } from "@mailvanta/backend/campaigns";

// One-click unsubscribe (RFC 8058). Gmail and other mail apps POST here from their own Unsubscribe button,
// so it works without a login, a page or a confirmation.
export async function POST(_: Request, ctx: RouteContext<"/api/unsubscribe/[token]">) {
  const { token } = await ctx.params;
  const ok = await unsubscribe(token);
  return new Response(ok ? "Unsubscribed" : "Unknown link", { status: ok ? 200 : 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

/** Someone opened the one-click address in a browser: show the normal page instead. */
export async function GET(request: Request, ctx: RouteContext<"/api/unsubscribe/[token]">) {
  const { token } = await ctx.params;
  return Response.redirect(new URL(`/u/${encodeURIComponent(token)}`, request.url), 303);
}
