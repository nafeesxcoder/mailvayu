import { attachment } from "@mailvanta/backend/inbox";
import { currentUser } from "@/lib/auth/session";

/** Downloads an attachment for a signed-in member of the message's workspace. Always as a download, never shown inline. */
export async function GET(_: Request, ctx: RouteContext<"/api/inbox/attachment/[id]/[index]">) {
  const user = await currentUser();
  if (!user) return new Response("Log in first.", { status: 401 });
  const { id, index } = await ctx.params;
  const file = await attachment(user.workspace.id, id, Number(index));
  if (!file) return new Response("This attachment isn’t available.", { status: 404 });
  const name = file.filename.replace(/[^\w.\- ()]/g, "_").slice(0, 150) || "attachment";
  return new Response(new Uint8Array(file.content), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    },
  });
}
