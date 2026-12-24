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
/** Adds by hand: `email` is what's typed in the box, one address or many. */
async function addContact(b, { email, lists, ...fields }) {
  return b.submit("/contacts/new", { emails: email, ...(lists && { listId: lists[0] }), ...fields }, { pick: 'name="emails"' });
}
// React splits text with <!-- --> markers; pages are easier to read without them.
const plain = (res) => res.text.replace(/<!-- -->/g, "");
async function importFile(b, file, fields = {}) {
  return plain(await b.submit("/contacts/import", { file, newList: "Imported", ...fields }));
}
// Sorted here, as the database's sort order for "-" and digits depends on its collation.
const inList = async (id) => (await q("select c.email, c.first_name, c.last_name, c.company, c.consent_source from contacts c join list_members m on m.contact_id = c.id where m.list_id = $1", [id])).sort((x, y) => (x.email < y.email ? -1 : 1));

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

  test("add, edit and delete a contact: only the email is needed", async () => {
    const b = await user();
    const form = (await b.go("/contacts/new")).text;
    assert.match(form, /<textarea[^>]*name="emails"/);
    assert.doesNotMatch(form, /consentSource|agreed to/, "no consent question");
    assert.doesNotMatch(form, /name="(firstName|company)"[^>]*required/, "name and company are optional");
    const bad = await addContact(b, { email: "nope" });
    assert.match(bad.text, /This isn’t an email address: nope/);
    assert.match(bad.text, /<textarea[^>]*>nope<\/textarea>/, "what was typed stays to be fixed");

    assert.equal(done(await addContact(b, { email: "  Asha@Example.COM ", firstName: "Asha", lastName: "Rao", company: "Rao & Sons" })), "asha@example.com was added to “My contacts”.");
    assert.equal(done(await addContact(b, { email: "asha@example.com" })), "You already had asha@example.com. It’s in “My contacts” now.");
    const list = (await b.go("/contacts")).text;
    assert.match(list, /Asha Rao/);
    assert.match(list, /asha@example\.com/);
    assert.match(list, /Rao &amp; Sons/);
    assert.doesNotMatch(list, />Consent</);
    assert.deepEqual((await inList(await listId(b, "My contacts"))).map((c) => [c.email, c.company, c.consent_source]), [["asha@example.com", "Rao & Sons", "Added by hand"]]);

    const id = await contactId("asha@example.com");
    assert.equal(done(await b.submit(`/contacts/${id}`, { email: "asha@example.com", firstName: "Asha", lastName: "Verma" })), "Contact saved.");
    assert.match((await b.go(`/contacts/${id}`)).text, /Asha Verma/);

    assert.equal(done(await b.submit(`/contacts/${id}`, {}, { pick: 'name="ids"' })), "Contact deleted.");
    assert.equal(await contactId("asha@example.com"), undefined);
    assert.equal((await b.go(`/contacts/${id}`)).text.includes("Asha"), false);
  });

  test("add many by typing or pasting: repeats once, names from mail apps, bad entries stay to fix", async () => {
    const b = await user();
    // With only email IDs there's no Company column.
    await addContact(b, { email: "solo@example.com" });
    assert.doesNotMatch((await b.go("/contacts")).text, />Company</);

    const typed = 'p1@example.com, P2@example.com\n"Rao, Asha" <p-asha@example.com>; Ben Lee <p-ben@example.com>\nnot-an-email\np1@example.com\nmailto:p3@example.com.';
    const res = await addContact(b, { email: typed });
    assert.match(plain(res), /Added 5 new contacts to “My contacts”\./);
    assert.match(res.text, /This isn’t an email address: not-an-email/);
    assert.match(res.text, /<textarea[^>]*>not-an-email<\/textarea>/, "only the bad entry is left in the box");
    const mine = await listId(b, "My contacts");
    assert.deepEqual((await inList(mine)).map((c) => [c.email, c.first_name, c.last_name, c.consent_source]), [
      ["p-asha@example.com", "Asha", "Rao", "Added by hand"], ["p-ben@example.com", "Ben", "Lee", "Added by hand"],
      ["p1@example.com", "", "", "Added by hand"], ["p2@example.com", "", "", "Added by hand"], ["p3@example.com", "", "", "Added by hand"],
      ["solo@example.com", "", "", "Added by hand"],
    ]);

    // Into another list: people already saved join it too. A name typed in the form is ignored for several addresses.
    await b.submit("/contacts/lists", { name: "Canada" });
    const canada = await listId(b, "Canada");
    assert.equal(done(await addContact(b, { email: "p4@example.com p1@example.com", lists: [canada], firstName: "Nope" })), "Added 1 new contact to “Canada”. 1 contact you already had is in it now.");
    assert.deepEqual((await inList(canada)).map((c) => [c.email, c.first_name]), [["p1@example.com", ""], ["p4@example.com", ""]]);
    // For one address the details fill in a saved contact.
    assert.equal(done(await addContact(b, { email: "p4@example.com", firstName: "Pia", company: "Pia Co", lists: [canada] })), "You already had p4@example.com. Its details were updated, and it’s in “Canada” now.");
    assert.deepEqual((await inList(canada)).map((c) => [c.email, c.first_name, c.company]), [["p1@example.com", "", ""], ["p4@example.com", "Pia", "Pia Co"]]);
    // Someone who can't be emailed is said so.
    await b.submit("/contacts/suppressed", { email: "p5@example.com" });
    assert.equal(done(await addContact(b, { email: "p5@example.com" })), "p5@example.com was added to “My contacts”. It’s on your unsubscribe list, so it won’t get email.");
    assert.match((await addContact(b, { email: "   " })).text, /Enter at least one email address/);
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
    assert.match(await importFile(b, csv("people.csv", "name,phone\nA,1")), /couldn’t find any email addresses in this file/);
    assert.match(await importFile(b, csv("people.xlsx", "email\na@example.com")), /Choose a \.csv file/);
    assert.match(await importFile(b, csv("people.csv", "email\nbad\nworse")), /No row in this file has a valid email address/);
    assert.equal((await q("select count(*)::int n from contacts where email = 'a@example.com'"))[0].n, 0);
  });

  test("CSV import needs only email addresses: no heading, any heading name, no consent question", async () => {
    const b = await user();
    assert.doesNotMatch((await b.go("/contacts/import")).text, /consentSource|agreed to/);
    // A plain column of addresses, as copied out of a sheet. With no list named, the list is named after the file.
    const bare = await importFile(b, csv("usa leads.csv", "h1@example.com\nH2@example.com\nnot-an-email\n"), { newList: "" });
    assert.match(bare, /2 new contacts to “usa leads”/);
    assert.match(bare, /1 row had no valid email/);
    assert.deepEqual((await inList(await listId(b, "usa leads"))).map((c) => [c.email, c.consent_source]), [["h1@example.com", "Imported from usa leads.csv"], ["h2@example.com", "Imported from usa leads.csv"]]);
    // A heading that isn't "Email", with other columns around it.
    assert.match(await importFile(b, csv("x.csv", "Company,Contact,Name\nAcme,h3@example.com,Hana Ito\nBeta,h4@example.com,"), { newList: "Other" }), /2 new contacts to “Other”/);
    assert.deepEqual((await inList(await listId(b, "Other"))).map((c) => [c.email, c.first_name, c.last_name, c.company]), [["h3@example.com", "Hana", "Ito", "Acme"], ["h4@example.com", "", "", "Beta"]]);
    // A text file with one address per line.
    assert.match(await importFile(b, new File(["h5@example.com\nh6@example.com\n"], "list.txt", { type: "text/plain" })), /2 new contacts to “Imported”/);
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

  test("select all: delete ticked rows, or every contact a search or list chooses, on all pages", async () => {
    const b = await user();
    const lines = ["email,company"];
    for (let i = 0; i < 120; i++) lines.push(`sel${i}@example.com,${i < 70 ? "Alpha" : "Beta"}`);
    assert.match(await importFile(b, csv("sel.csv", lines.join("\n")), { newList: "Sel" }), /120 new contacts/);
    const page = (await b.go("/contacts")).text;
    assert.match(page, /aria-label="Select all contacts on this page"/);
    const ws = (await q("select workspace_id from contacts where email = 'sel0@example.com'"))[0].workspace_id;
    const left = async () => (await q("select count(*)::int n from contacts where workspace_id = $1", [ws]))[0].n;
    const remove = (fields) => b.submit("/contacts", fields, { pick: 'name="ids"' });

    assert.equal(done(await remove({ ids: [await contactId("sel0@example.com"), await contactId("sel1@example.com")] })), "2 contacts deleted.");
    assert.equal(await left(), 118);
    // Every contact the search chooses, not just the 50 on the first page.
    assert.equal(done(await remove({ all: "1", q: "alpha", list: "" })), "68 contacts deleted.");
    assert.equal(await left(), 50);
    // A list id that isn't one deletes nothing, rather than everyone.
    assert.equal(done(await remove({ all: "1", q: "", list: "not-a-list" })), "Select contacts to delete first.");
    assert.equal(await left(), 50);
    // Every contact in a list.
    assert.equal(done(await remove({ all: "1", q: "", list: await listId(b, "Sel") })), "50 contacts deleted.");
    assert.equal(await left(), 0);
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
    // Select all only ever reaches B's own contacts, even with A's list or a search for A's contact.
    await b.submit("/contacts", { all: "1", q: "secret", list: "" }, { pick: 'name="ids"' });
    await b.submit("/contacts", { all: "1", q: "", list: aList }, { pick: 'name="ids"' });
    await b.submit("/contacts/lists", { id: aList }, { pick: 'name="id"' }).catch(() => {});
    assert.match((await addContact(b, { email: "sneaky@example.com", lists: [aList] })).text, /That list no longer exists/);
    assert.equal(await contactId("sneaky@example.com"), undefined, "nothing is added to another workspace's list");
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
