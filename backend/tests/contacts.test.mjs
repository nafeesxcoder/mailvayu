// End-to-end tests for what's left of contacts: the old pages now open Write new email, and the unsubscribe list
// (reached from Settings) still keeps people from getting emails. See helpers.mjs for the set-up.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { stack } from "./helpers.mjs";

const t = stack({ name: "mailvanta_test_contacts", port: 3101, smtpPort: 1027, webPort: 8027 });
const { Browser, loggedIn } = t;

const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const workspaceOf = async (email) => (await q("select m.workspace_id from members m join users u on u.id = m.user_id where u.email = $1", [email]))[0].workspace_id;

async function user() {
  const u = await loggedIn();
  u.b.email = u.email;
  return u.b;
}

describe("contacts", { concurrency: 4 }, () => {
  test("contacts pages need a login", async () => {
    // The old Contacts pages go to Write new email, which itself needs a login.
    for (const path of ["/contacts", "/contacts/new", "/campaigns/new", "/contacts/suppressed"]) {
      const res = await new Browser().go(path);
      assert.equal(res.status, 307, path);
      assert.match(res.location ?? "", path.startsWith("/contacts/s") || path === "/campaigns/new" ? /^\/login/ : /^\/campaigns\/new$/, path);
    }
  });

  test("people are pasted into each email, so the Contacts pages open Write new email instead", async () => {
    const b = await user();
    for (const path of ["/contacts", "/contacts/new", "/contacts/import", "/contacts/lists", "/contacts/00000000-0000-0000-0000-000000000000"]) {
      const res = await b.go(path);
      assert.equal(res.location, "/campaigns/new", path);
    }
    const dash = (await b.go("/dashboard")).text;
    assert.doesNotMatch(dash, /href="\/contacts/, "no Contacts link in the sidebar or on the dashboard");
    assert.match((await b.go("/settings")).text, /href="\/contacts\/suppressed">Open list/, "Settings opens the unsubscribe list");
    assert.match((await b.go("/contacts/suppressed")).text, /Nobody has unsubscribed/);
  });

  test("unsubscribe list", async () => {
    const b = await user();
    assert.match((await b.submit("/contacts/suppressed", { email: "Stop@Example.com" })).text, /stop@example\.com won’t get any more emails/);
    const ws = await workspaceOf(b.email);

    // Someone who unsubscribed themselves can't be put back by the workspace.
    await q("insert into suppressions (workspace_id, email, reason) values ($1, 'gone@example.com', 'unsubscribed')", [ws]);
    const page = (await b.go("/contacts/suppressed")).text;
    assert.match(page, /gone@example\.com[\s\S]*?They asked to stop/);
    // Posting the "Allow again" form with their address is refused...
    await b.submit("/contacts/suppressed", { email: "gone@example.com" }, { pick: 'value="stop@example.com"' });
    assert.equal((await q("select count(*)::int n from suppressions where workspace_id = $1", [ws]))[0].n, 2);
    // ...while an address you blocked yourself can be allowed again.
    await b.submit("/contacts/suppressed", {}, { pick: 'value="stop@example.com"' });
    assert.equal((await q("select count(*)::int n from suppressions where workspace_id = $1", [ws]))[0].n, 1, "manual block removed, unsubscribe kept");
    assert.equal((await q("select reason from suppressions where workspace_id = $1", [ws]))[0].reason, "unsubscribed");
  });

  test("one workspace can never see or change another's unsubscribe list", async () => {
    const a = await user(), b = await user();
    await a.submit("/contacts/suppressed", { email: "secret@example.com" });
    assert.doesNotMatch((await b.go("/contacts/suppressed?q=secret")).text, /secret@example\.com/);
    // B allowing A's address again only touches B's own list.
    await b.submit("/contacts/suppressed", { email: "other@example.com" });
    await b.submit("/contacts/suppressed", { email: "secret@example.com" }, { pick: 'value="other@example.com"' });
    assert.equal((await q("select count(*)::int n from suppressions where workspace_id = $1", [await workspaceOf(a.email)]))[0].n, 1, "A's block stays");
  });
});
