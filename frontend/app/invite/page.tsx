import type { Metadata } from "next";
import Link from "next/link";
import { inviteInfo } from "@mailvanta/backend/team";
import { HeroStamp } from "@/components/HeroStamp";
import { Logo } from "@/components/Logo";
import { currentUser } from "@/lib/auth/session";
import { acceptInvite } from "@/lib/team/actions";

export const metadata: Metadata = { title: "Join a workspace", referrer: "no-referrer", robots: { index: false } };

export default async function Invite({ searchParams }: PageProps<"/invite">) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";
  const [info, user] = await Promise.all([inviteInfo(token), currentUser()]);
  const next = encodeURIComponent(`/invite?token=${token}`);
  return (
    <main className="missing">
      <Logo />
      <HeroStamp art="people" sizes="240px" />
      {!info ? <>
        <h1>This invitation can’t be used</h1>
        <p>It has expired, was cancelled or was already accepted. Ask for a new one.</p>
        <Link className="btn" href="/login">Go to login</Link>
      </> : <>
        <h1>Join {info.workspace}</h1>
        <p>You were invited as {info.role === "admin" ? "an admin" : "a member"}, with {info.email}.</p>
        {typeof sp.error === "string" && <p className="notice bad" role="alert">{sp.error.slice(0, 200)}</p>}
        {user ? (
          user.email === info.email
            ? <form action={acceptInvite}><input type="hidden" name="token" value={token} /><button className="btn">Join workspace</button></form>
            : <p className="notice">You’re logged in as {user.email}. Log out, then log in as {info.email} to accept.</p>
        ) : (
          <div className="row">
            <Link className="btn" href={`/login?next=${next}`}>Log in to accept</Link>
            <Link className="btn outline" href="/register">Create an account</Link>
          </div>
        )}
        {!user && <p className="fine">New to MailVayu? Create an account with {info.email}, confirm it, then open this link again.</p>}
      </>}
    </main>
  );
}
