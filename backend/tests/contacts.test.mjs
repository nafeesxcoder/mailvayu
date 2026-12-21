// End-to-end tests for contacts, lists, CSV import and the unsubscribe list. See helpers.mjs for the set-up.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { stack } from "./helpers.mjs";

const t = stack({ name: "mailvanta_test_contacts", port: 3101, smtpPort: 1027, webPort: 8027 });
const { Browser, loggedIn } = t;

const csv = (name, text) => new File([text], name, { type: "text/csv" });
const q = async (sql, args) => (await t.db.query(sql, args)).rows;
const contactId = async (email) => (await q("select id from contacts where email = $1", [email]))[0]?.id;
const listId = async (b, name) => (await q("select l.id from lists l join members m on m.workspace_id = l.workspace_id join users u on u.id = m.user_id where l.name = $1 and u.email = $2", [name, b.email]))[0]?.id;
const done = (res) => decodeURIComponent(new URL(res.location ?? "/", t.BASE).searchParams.get("done") ?? "");

async function user() {
  const u = await loggedIn();
  u.b.email = u.email;
  return u.b;
}
async function addContact(b, fields) {
  return b.submit("/contacts/new", { consentSource: "Existing customer", ...fields });
}
async function importFile(b, file, fields = {}) {
  // React splits text with <!-- --> markers; the report is easier to read without them.
  return (await b.submit("/contacts/import", { file, consentSource: "Existing customer", newList: "Imported", ...fields })).text.replace(/<!-- -->/g, "");
}

describe("contacts", { concurrency: 4 }, () => {
  test("contacts pages need a login", async () => {
    for (const path of ["/contacts", "/contacts/new", "/contacts/import", "/contacts/lists", "/contacts/suppressed"]) {
      const res = await new Browser().go(path);
      assert.equal(res.status, 307, path);
    }
  });

  test("empty workspace shows how to start", async () => {
    const b = await user();
    const page = (await b.go("/contacts")).text;
    assert.match(page, /No contacts yet/);
    assert.match(page, /href="\/contacts"/, "Contacts is in the sidebar");
    assert.match((await b.go("/contacts/lists")).text, /No lists yet/);
    assert.match((await b.go("/contacts/suppressed")).text, /Nobody has unsubscribed/);
  });

  test("add, edit and delete a contact", async () => {
    const b = await user();
    const bad = await addContact(b, { email: "nope", consentSource: "" });
    assert.match(bad.text, /Enter a valid email address/);
    assert.match(bad.text, /Say how these people agreed/);

    assert.equal(done(await addContact(b, { email: "  Asha@Example.COM ", firstName: "Asha", lastName: "Rao", company: "Rao & Sons" })), "Contact added.");
    assert.match((await addContact(b, { email: "asha@example.com" })).text, /A contact with this email already exists/);
    const list = (await b.go("/contacts")).text;
    assert.match(list, /Asha Rao/);
    assert.match(list, /asha@example\.com/);
    assert.match(list, /Rao &amp; Sons/);

    const id = await contactId("asha@example.com");
    assert.equal(done(await b.submit(`/contacts/${id}`, { email: "asha@example.com", firstName: "Asha", lastName: "Verma", consentSource: "Website signup form" })), "Contact saved.");
    assert.match((await b.go(`/contacts/${id}`)).text, /Asha Verma/);

    assert.equal(done(await b.submit(`/contacts/${id}`, {}, { pick: 'name="ids"' })), "Contact deleted.");
    assert.equal(await contactId("asha@example.com"), undefined);
    assert.equal((await b.go(`/contacts/${id}`)).text.includes("Asha"), false);
  });

  test("CSV import adds, skips and reports", async () => {
    const b = await user();
    const file = [
      "\uFEFFEmail,First name,Last name,Company",
      "one@example.com,One,Person,Acme",
      "TWO@example.com,Two,,\"Big, Co\"",
      "not-an-email,Bad,Row,",
      ",Empty,Row,",
      "one@example.com,Again,Repeat,",
      "\"three@example.com\",\"Th\"\"ree\",X,",
      "",
    ].join("\r\n");
    const report = await importFile(b, csv("people.csv", file), { newList: "January" });
    assert.match(report, /Import finished/);
    assert.match(report, /3 new contacts to “January/);
    assert.match(report, /1 row repeated an email/);
    assert.match(report, /2 rows had no valid email/);
    assert.match(report, /not-an-email/);
    const rows = await q("select email, first_name, company from contacts c join list_members m on m.contact_id = c.id join lists l on l.id = m.list_id where l.name = 'January' order by email");
    assert.deepEqual(rows.map((r) => [r.email, r.first_name, r.company]), [["one@example.com", "One", "Acme"], ["three@example.com", "Th\"ree", ""], ["two@example.com", "Two", "Big, Co"]]);

    const again = await importFile(b, csv("people.csv", "email;name\none@example.com;Changed Name\nfour@example.com;Four Last"), { listId: await listId(b, "January"), newList: "" });
    assert.match(again, /1 new contact to /);
    assert.match(again, /1 saved contact was added to the list without changes/);
    assert.equal((await q("select first_name from contacts where email = 'one@example.com'"))[0].first_name, "One", "existing contacts are left alone by default");
    assert.deepEqual((await q("select first_name, last_name from contacts where email = 'four@example.com'"))[0], { first_name: "Four", last_name: "Last" });

    const update = await importFile(b, csv("people.csv", "email,first name\none@example.com,Updated"), { newList: "January", updateExisting: "on" });
    assert.match(update, /1 contact that was already saved/);
    assert.equal((await q("select first_name from contacts where email = 'one@example.com'"))[0].first_name, "Updated");
  });

  test("CSV import refuses files it can't use", async () => {
    const b = await user();
    assert.match(await importFile(b, csv("people.csv", "name,phone\nA,1")), /couldn’t find an “Email” column/);
    assert.match(await importFile(b, csv("people.xlsx", "email\na@example.com")), /Choose a \.csv file/);
    assert.match(await importFile(b, csv("people.csv", "email\na@example.com"), { consentSource: "" }), /Say how these people agreed/);
    assert.match(await importFile(b, csv("people.csv", "email\na@example.com"), { newList: "" }), /Choose a list, or name a new one/);
    assert.match(await importFile(b, csv("people.csv", "email\nbad\nworse")), /No row in this file has a valid email address/);
    assert.equal((await q("select count(*)::int n from contacts where email = 'a@example.com'"))[0].n, 0);
  });

  test("large import, search and pages", async () => {
    const b = await user();
    const lines = ["email,first name,company"];
    for (let i = 0; i < 10_000; i++) lines.push(`bulk${i}@example.com,Bulk${i},${i % 2 ? "Odd Ltd" : "Even Ltd"}`);
    const started = Date.now();
    assert.match(await importFile(b, csv("big.csv", lines.join("\n")), { newList: "Big" }), /10,000 new contacts/);
    assert.ok(Date.now() - started < 20_000, "10,000 contacts import in under 20 seconds");

    const first = (await b.go("/contacts")).text;
    assert.match(first, /10,000<!-- --> <!-- -->contacts<!-- --> · page <!-- -->1<!-- --> of <!-- -->200/);
    assert.equal(first.match(/name="ids"/g).length, 50);
    const last = (await b.go("/contacts?page=200")).text;
    assert.equal(last.match(/name="ids"/g).length, 50);
    assert.doesNotMatch(last, />Next</);
    const search = (await b.go("/contacts?q=bulk999%40")).text;
    assert.match(search, /bulk999@example\.com/);
    assert.equal(search.match(/name="ids"/g).length, 1);
    assert.match((await b.go("/contacts?q=%25")).text, /No contacts match/, "% is searched literally");
    const odd = (await b.go(`/contacts?q=odd&list=${await listId(b, "Big")}`)).text;
    assert.match(odd, /5,000<!-- --> <!-- -->matching/);
  });

  test("lists: create, rename, delete keeps contacts", async () => {
    const b = await user();
    assert.match((await b.submit("/contacts/lists", { name: "VIP" })).text, /List “VIP” created/);
    assert.match((await b.submit("/contacts/lists", { name: "VIP" })).text, /already have a list with this name/);
    const vip = await listId(b, "VIP");
    await addContact(b, { email: "vip@example.com", lists: [vip] });
    assert.match((await b.go("/contacts/lists")).text, /VIP[\s\S]*?>1</);
    await b.submit("/contacts/lists", { name: "Top clients" }, { pick: [`value="${vip}"`, `name="name"`] });
    assert.match((await b.go("/contacts/lists")).text, /Top clients/);
    const res = await b.submit("/contacts/lists", {}, { pick: `name="id" value="${vip}"/><button` });
    assert.match(done(res), /List deleted/);
    assert.equal((await q("select count(*)::int n from lists where id = $1", [vip]))[0].n, 0);
    assert.ok(await contactId("vip@example.com"), "contact is kept");
  });

  test("unsubscribe list", async () => {
    const b = await user();
    await addContact(b, { email: "stop@example.com" });
    assert.match((await b.submit("/contacts/suppressed", { email: "Stop@Example.com" })).text, /stop@example\.com won’t get any more emails/);
    assert.match((await b.go("/contacts")).text, /Blocked by you/);
    assert.match(await importFile(b, csv("x.csv", "email\nstop@example.com\nfine@example.com")), /1 contact is on your unsubscribe list/);

    // Someone who unsubscribed themselves can't be put back by the workspace.
    const ws = (await q("select workspace_id from contacts where email = 'stop@example.com'"))[0].workspace_id;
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

  test("one workspace can never see or change another's contacts", async () => {
    const a = await user(), b = await user();
    await a.submit("/contacts/lists", { name: "Private list" });
    const aList = await listId(a, "Private list");
    await addContact(a, { email: "secret@example.com", firstName: "Secret", lists: [aList] });
    const aId = await contactId("secret@example.com");

    assert.doesNotMatch((await b.go("/contacts?q=secret")).text, /secret@example\.com/);
    assert.doesNotMatch((await b.go(`/contacts/${aId}`)).text, /secret@example\.com|Secret/);
    assert.doesNotMatch((await b.go(`/contacts?list=${aList}`)).text, /secret@example\.com/);
    assert.doesNotMatch((await b.go("/contacts/lists")).text, /Private list/);

    // Posting another workspace's ids straight to the actions does nothing.
    await addContact(b, { email: "mine@example.com" });
    const mine = await contactId("mine@example.com");
    const edit = await b.submit(`/contacts/${mine}`, { id: aId, email: "hacked@example.com", consentSource: "x" });
    assert.match(edit.text, /This contact no longer exists/);
    await b.submit(`/contacts/${mine}`, { ids: [aId] }, { pick: 'name="ids"' });
    await b.submit("/contacts/lists", { id: aList }, { pick: 'name="id"' }).catch(() => {});
    await addContact(b, { email: "sneaky@example.com", lists: [aList] });
    assert.match(await importFile(b, csv("x.csv", "email\nx1@example.com"), { listId: aList, newList: "" }), /That list no longer exists/);
    await b.submit("/contacts/suppressed", { email: "secret@example.com" });

    const left = await q("select c.email, c.first_name, (select count(*)::int from list_members m where m.list_id = $1) members from contacts c where c.id = $2", [aList, aId]);
    assert.deepEqual(left, [{ email: "secret@example.com", first_name: "Secret", members: 1 }]);
    assert.equal((await q("select count(*)::int n from lists where id = $1", [aList]))[0].n, 1);
    const aWs = (await q("select workspace_id from contacts where id = $1", [aId]))[0].workspace_id;
    assert.equal((await q("select count(*)::int n from suppressions where workspace_id = $1", [aWs]))[0].n, 0, "B's block only affects B");
    assert.doesNotMatch((await a.go("/contacts")).text, /Blocked by you/);
  });
});
