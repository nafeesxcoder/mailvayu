import type { Metadata } from "next";
import { Badge, PageHead, SampleNote } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { accounts, num } from "@/lib/sample";

export const metadata: Metadata = { title: "Email accounts" };

export default async function Accounts() {
  await requireUser();
  return (
    <>
      <PageHead title="Email accounts" text="The addresses MailVanta sends from, and how much of today’s limit each has used." action={<button className="btn" disabled title="Available once the backend is connected">Connect account</button>} />
      <SampleNote />
      <div className="accounts">
        {accounts.map((a) => (
          <section className="panel" key={a.email}>
            <div className="between"><h2>{a.email}</h2><Badge>{a.state}</Badge></div>
            <p>{a.provider}</p>
            <progress value={a.used} max={a.limit} aria-label={`Daily limit used by ${a.email}`} />
            <p className="fine">{a.state === "Connected" ? `${num(a.used)} of ${num(a.limit)} sent today` : "Sign-in to the mail server failed. Check the password and port."}</p>
          </section>
        ))}
      </div>
    </>
  );
}
