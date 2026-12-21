import { Sidebar } from "@/components/Sidebar";
import { requireUser } from "@/lib/auth/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="shell">
      <Sidebar name={user.name} workspace={user.workspace.name} isAdmin={user.isPlatformAdmin} />
      <main className="content">{children}</main>
    </div>
  );
}
