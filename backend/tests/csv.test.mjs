// Unit tests for the CSV reader. These need no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findColumns, mapHeaders, parseCsv } from "../src/contacts/csv.ts";

test("reads quotes, commas, line breaks and CRLF", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","he said ""hi"""\r\n"multi\nline",z\n'), [["a", "b"], ["x, y", 'he said "hi"'], ["multi\nline", "z"]]);
});

test("detects semicolons and tabs, drops a BOM and blank lines", () => {
  assert.deepEqual(parseCsv("\uFEFFemail;name\n\na@b.c;A\n"), [["email", "name"], ["a@b.c", "A"]]);
  assert.deepEqual(parseCsv("email\tname\na@b.c\tA"), [["email", "name"], ["a@b.c", "A"]]);
});

test("keeps a last row with no line break", () => {
  assert.deepEqual(parseCsv("email\na@b.c"), [["email"], ["a@b.c"]]);
});

test("finds columns by common header names", () => {
  assert.deepEqual(mapHeaders(["E-mail Address", "First_Name", "Surname", "Organisation"]), { email: 0, firstName: 1, lastName: 2, company: 3 });
  assert.deepEqual(mapHeaders(["Full name", "Email"]), { email: 1, name: 0 });
  assert.equal(mapHeaders(["name", "phone"]), null);
});

test("finds the email column with no header row, or under any header name", () => {
  const isEmail = (s) => /^[^@\s]+@[^@\s]+\.[a-z]+$/i.test(s);
  // Just addresses: every row is a contact.
  assert.deepEqual(findColumns([["a@b.co"], ["c@d.co"]], isEmail), { map: { email: 0 }, start: 0 });
  // A header that isn't "Email": the column holding addresses is used, the other headers still count.
  assert.deepEqual(findColumns([["Company", "Contact", "Name"], ["Acme", "a@b.co", "A"]], isEmail), { map: { company: 0, name: 2, email: 1 }, start: 1 });
  assert.deepEqual(findColumns([["Email ID", "x"], ["a@b.co", "1"]], isEmail), { map: { email: 0 }, start: 1 });
  assert.equal(findColumns([["name", "phone"], ["A", "1"]], isEmail), null);
  assert.equal(findColumns([], isEmail), null);
});
