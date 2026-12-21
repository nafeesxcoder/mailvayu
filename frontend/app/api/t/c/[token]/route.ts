import { recordClick } from "@mailvanta/backend/campaigns";

/** Tracked button links: records the click, then sends the person on to the real page. */
export async function GET(request: Request, ctx: RouteContext<"/api/t/c/[token]">) {
  const { token } = await ctx.params;
  const params = new URL(request.url).searchParams;
  const target = await recordClick(token, params.get("u") ?? "", params.get("s") ?? "").catch(() => null);
  if (!target) return new Response("This link is broken.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
