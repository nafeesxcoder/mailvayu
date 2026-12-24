import { mailAttachment } from "@mailvanta/backend/mailbox";
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/session";

/** Downloads an attachment from one of the workspace's mailboxes. Always as a download, never shown inline. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/mail/[account]/attachment">) {
  const user = await currentUser();
  if (!user) return new Response("Log in first.", { status: 401 });
  const { account } = await ctx.params;
  const sp = req.nextUrl.searchParams;
  const file = await mailAttachment(user.workspace.id, account, sp.get("v"), sp.get("uid"), sp.get("i"));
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
