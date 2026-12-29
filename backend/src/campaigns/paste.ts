// Reads the people a campaign goes to from text pasted out of Excel or Google Sheets (one person per line, cells
// split by tabs, commas or semicolons), or a typed list with several addresses on one line. A first line of headings such as "Email  First name  Company" says which
// cell is which, so {{first_name}} and {{company}} can be filled in; without one, only the email is used.
// Plain code with no imports, so the composer can count addresses as they're pasted.

/** The most people one email can go to, until an admin changes it (see system.ts). */
export const MAX_PASTE = 100;

export type Pasted = { email: string; firstName: string; lastName: string; company: string };

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const clean = (cell: string) => cell.trim().replace(/^"(.*)"$/s, "$1").replace(/^<(.*)>$/, "$1").trim();
const key = (cell: string) => cell.toLowerCase().replace(/[^a-z]/g, "");
const HEADINGS: Record<string, keyof Pasted> = {
  email: "email", emailaddress: "email", emailid: "email", mail: "email", email1: "email",
  firstname: "firstName", first: "firstName", name: "firstName", fname: "firstName", fullname: "firstName", contactname: "firstName",
  lastname: "lastName", last: "lastName", surname: "lastName", lname: "lastName",
  company: "company", companyname: "company", organization: "company", organisation: "company", business: "company", account: "company",
};

export function parsePasted(text: string): { people: Pasted[]; skipped: number; repeated: number } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cellsOf = (line: string) => line.split(line.includes("\t") ? "\t" : /[,;]/).map(clean);
  let columns: (keyof Pasted | null)[] | null = null;
  if (lines.length && !lines[0].includes("@")) {
    const head = cellsOf(lines[0]).map((c) => HEADINGS[key(c)] ?? null);
    if (head.includes("email")) { columns = head; lines.shift(); }
  }
  const seen = new Set<string>();
  const people: Pasted[] = [];
  let skipped = 0, repeated = 0;
  const add = (person: Pasted) => {
    if (seen.has(person.email)) { repeated++; return; }
    seen.add(person.email);
    people.push(person);
  };
  for (const line of lines) {
    // Typed or pasted as a list ("a@x.com, b@x.com c@x.com"): every address on the line is a person. Rows from Excel
    // or Sheets come with tabs and keep one person per row.
    if (!columns && !line.includes("\t")) {
      const found = line.split(/[\s,;]+/).map(clean).filter((c) => EMAIL.test(c));
      if (found.length > 1) { for (const email of found) add({ email: email.toLowerCase(), firstName: "", lastName: "", company: "" }); continue; }
    }
    const cells = cellsOf(line);
    const at = columns && columns.indexOf("email") < cells.length && EMAIL.test(cells[columns.indexOf("email")]) ? columns.indexOf("email") : cells.findIndex((c) => EMAIL.test(c));
    if (at < 0) { skipped++; continue; }
    const email = cells[at].toLowerCase();
    const person: Pasted = { email, firstName: "", lastName: "", company: "" };
    if (columns) columns.forEach((col, i) => { if (col && col !== "email" && cells[i] && !person[col]) person[col] = cells[i].slice(0, 100); });
    // "Asha Rao" under a Name heading: the first word is the first name, unless a Last name column was given.
    if (columns && !columns.includes("lastName") && person.firstName.includes(" ")) [person.firstName, person.lastName] = [person.firstName.split(/\s+/)[0], person.firstName.split(/\s+/).slice(1).join(" ")];
    add(person);
  }
  return { people, skipped, repeated };
}
