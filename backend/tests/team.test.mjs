// End-to-end tests for teams: invitations, roles, removing, leaving and switching workspaces.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PASSWORD, stack } from "./helpers.mjs";

const t = stack({ name: "mailvanta_test_team", port: 3107, smtpPort: 1034, webPort: 8034 });
const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const clean = (res) => res.text.replace(/<!-- -->/g, "");
const done = (res) => decodeURIComponent(new URL(res.location ?? "/", t.BASE).searchParams.get("done") ?? "");

async function user(name) {
  const u = await t.loggedIn(name);
  const [{ workspace_id: ws, id }] = await q("select m.workspace_id, u.id from members m join users u on u.id = m.user_id where u.email = $1", [u.email]);
  return { ...u, ws, id };
}
async function invite(owner, email, role = "member") {
  const res = await owner.b.submit("/team", { email, role });
  assert.match(clean(res), new RegExp(`Invitation sent to ${email.replace(".", "\\.")}`));
  const mail = await t.waitMail(email, undefined);
  return t.link(t.mailTo(email).find((m) => /invited you/.test(m.subject)) ?? mail);
}

describe("team", { concurrency: 1 }, () => {
  test("invite, accept, switch workspaces and leave", async () => {
    const owner = await user("Owner One");
    await q("update workspaces set name = 'Acme Team' where id = $1", [owner.ws]);
    const member = await user("Mira Member");
    const link = await invite(owner, member.email);
    assert.match(link, /^\/invite\?token=/);
    assert.match(clean(await owner.b.go("/team")), new RegExp(`Invitations waiting[\\s\\S]*${member.email.replace(".", "\\.")}`));

    const page = clean(await member.b.go(link));
    assert.match(page, /Join Acme Team/);
    const joined = await member.b.submit(link, {}, { pick: ">Join workspace<" });
    assert.equal(joined.location, "/dashboard");
    assert.deepEqual((await q("select role from members where workspace_id = $1 and user_id = $2", [owner.ws, member.id])), [{ role: "member" }]);
    const dash = clean(await member.b.go("/dashboard"));
    assert.match(dash, /aria-label="Switch workspace"/, "two workspaces, so a switcher");
    assert.match(dash, /<option value="[^"]+" selected="">Acme Team<\/option>|Acme Team/);
    assert.match(clean(await member.b.go(link)), /can’t be used/, "an invitation works once");

    // Members can't manage the team or billing.
    const team = clean(await member.b.go("/team"));
    assert.doesNotMatch(team, /Send invitation/);
    assert.match(clean(await member.b.go("/billing")), /Only the workspace owner or an admin can change the plan/);

    // Switch back to their own workspace and again to Acme.
    await member.b.submit("/dashboard", { workspaceId: member.ws }, { pick: 'aria-label="Switch workspace"' });
    assert.doesNotMatch(clean(await member.b.go("/team")), /Owner One/);
    await member.b.submit("/dashboard", { workspaceId: owner.ws }, { pick: 'aria-label="Switch workspace"' });
    assert.match(clean(await member.b.go("/team")), /Owner One/);
    // Switching to a workspace you don't belong to does nothing.
    const stranger = await user("Stranger");
    await member.b.submit("/dashboard", { workspaceId: stranger.ws }, { pick: 'aria-label="Switch workspace"' });
    assert.doesNotMatch(clean(await member.b.go("/team")), /Stranger/);

    const left = await member.b.submit("/team", {}, { pick: ">Leave workspace<" });
    assert.equal(left.location, "/dashboard");
    assert.deepEqual(await q("select * from members where workspace_id = $1 and user_id = $2", [owner.ws, member.id]), []);
    assert.doesNotMatch(clean(await member.b.go("/team")), /Owner One/);
  });

  test("roles and removing people", async () => {
    const owner = await user("Olga Owner");
    const a = await user("Adi"), m = await user("Max");
    for (const u of [a, m]) await u.b.submit(await invite(owner, u.email), {}, { pick: ">Join workspace<" });
    assert.match(done(await owner.b.submit("/team", { role: "admin" }, { pick: [`value="${a.id}"`, 'name="role"'] })), /Role changed/);
    assert.deepEqual(await q("select role from members where workspace_id = $1 and user_id = $2", [owner.ws, a.id]), [{ role: "admin" }]);

    // The admin can invite members but not admins, and can remove members but not the owner.
    assert.match(clean(await a.b.go("/team")), /Send invitation/);
    // The backend module connects to the database it is given when first loaded, so set that first.
    Object.assign(process.env, { DATABASE_URL: t.env.DATABASE_URL, APP_URL: t.BASE, SMTP_HOST: "localhost", SMTP_PORT: "1034" });
    const { invite: inviteFn, removeMember, changeRole } = await import("../src/team.ts");
    {
      const actor = { id: a.id, email: a.email, name: "Adi", workspace: { id: owner.ws, name: "W" }, role: "admin" };
      assert.match((await inviteFn(actor, { email: "x@team.test", role: "admin" })).error, /Only the owner can invite admins/);
      assert.match((await removeMember(actor, owner.id)).error, /owner can’t be removed/);
      assert.match((await changeRole(actor, m.id, "admin")).error, /Only the owner can change roles/);
      await globalThis.mailvantaPool?.end(); globalThis.mailvantaPool = undefined;
    }
    assert.match(done(await a.b.submit("/team", {}, { pick: [`value="${m.id}"`, ">Remove<"] })), /no longer has access/);
    assert.equal(await t.isLoggedIn(m.b), false, "their session in that workspace ends");
    assert.deepEqual(await q("select * from members where workspace_id = $1 and user_id = $2", [owner.ws, m.id]), []);
  });

  test("an invitation only works for its own email, and login returns to it", async () => {
    const owner = await user("Owen");
    const other = await user("Wrong Person");
    const invitee = `invitee${Date.now()}@example.com`;
    const link = await invite(owner, invitee);
    assert.match(clean(await other.b.go(link)), new RegExp(`log in as ${invitee.replace(".", "\\.")}`, "i"));
    assert.doesNotMatch(clean(await other.b.go(link)), />Join workspace</);

    // Register the invited address, confirm it, then log in through the invitation link.
    const b = new t.Browser();
    await b.submit("/register", { name: "Invitee", email: invitee, password: PASSWORD });
    const confirm = t.link(await t.waitMail(invitee, "Confirm your email address"));
    await b.submit(confirm, {});
    await q("update workspaces set billing_status = 'trialing' where id in (select workspace_id from members m join users u on u.id = m.user_id where u.email = $1)", [invitee]);
    const login = await b.go(`/login?next=${encodeURIComponent(link)}`);
    assert.match(login.text, /name="next" value="\/invite\?token=/);
    const res = await b.submit(`/login?next=${encodeURIComponent(link)}`, { email: invitee, password: PASSWORD });
    assert.equal(res.location, link);
    assert.equal((await b.submit(link, {}, { pick: ">Join workspace<" })).location, "/dashboard");

    // A login link can't send people to another site.
    const evil = new t.Browser();
    const r = await evil.submit("/login?next=%2F%2Fevil.example", { email: invitee, password: PASSWORD }, { pick: 'name="password"' });
    assert.equal(r.location, "/dashboard");

    await owner.b.submit("/team", { email: "cancel@example.com" });
    const [{ id }] = await q("select id from invites where email = 'cancel@example.com'");
    assert.match(done(await owner.b.submit("/team", {}, { pick: [`value="${id}"`, ">Cancel<"] })), /cancelled/);
  });
});
