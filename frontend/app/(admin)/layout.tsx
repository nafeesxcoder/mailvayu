import type { Metadata } from "next";
import { messagesWaiting } from "@mailvanta/backend/admin";
import { supportWaiting } from "@mailvanta/backend/support";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { requirePlatformAdmin } from "@/lib/auth/session";
import "../(app)/workspace.css";
import "./admin.css";

/** The owner's admin panel: its own menu, without the workspace pages or billing banners. Others get a 404. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePlatformAdmin();
  const [waiting, support] = await Promise.all([messagesWaiting(user).catch(() => 0), supportWaiting(user).catch(() => 0)]);
  return (
    <div className="shell admin-shell">
      <AdminSidebar name={user.name} waiting={waiting} support={support} />
      <main className="content">{children}</main>
    </div>
  );
}
