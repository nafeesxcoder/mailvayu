import { listUsers } from "@mailvanta/backend/admin";
import { currentUser } from "@/lib/auth/session";

/** CSV of users for platform admins, with the same search and filter as the Users page. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user?.isPlatformAdmin) return new Response("Not found", { status: 404 });
  const p = new URL(request.url).searchParams;
  const { rows } = await listUsers(user, { q: p.get("q") ?? "", filter: p.get("f") ?? "", all: true });
  // A leading = + - @ would run as a formula in Excel, so such cells get a ' in front.
  const cell = (v: unknown) => { let s = v instanceof Date ? v.toISOString() : String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [["Name", "Email", "Status", "Platform admin", "Workspace", "Workspaces", "Joined", "Last login"],
    ...rows.map((u) => [u.name, u.email, u.disabledAt ? "Blocked" : u.confirmed ? "Active" : "Unconfirmed", u.isPlatformAdmin ? "Yes" : "No", u.workspace ?? "", u.workspaces, u.createdAt, u.lastSeen ?? ""])];
  return new Response("\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="mailvanta-users-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
