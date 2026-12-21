import { recordOpen } from "@mailvanta/backend/campaigns";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** The invisible image in tracked emails. Always answers with the image, even for unknown links. */
export async function GET(_: Request, ctx: RouteContext<"/api/t/o/[token]">) {
  const { token } = await ctx.params;
  await recordOpen(token).catch(() => {});
  return new Response(GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });
}
