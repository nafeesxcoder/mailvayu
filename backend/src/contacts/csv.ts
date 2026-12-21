// Reads a CSV file the way spreadsheet apps write it: quoted fields, commas or semicolons, CRLF, a BOM.

export function parseCsv(text: string): string[][] {
  text = text.replace(/^\uFEFF/, "");
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

export type Column = "email" | "firstName" | "lastName" | "name" | "company";

const HEADERS: Record<Column, string[]> = {
  email: ["email", "e-mail", "email address", "e-mail address", "mail", "emailaddress"],
  firstName: ["first name", "firstname", "first", "given name"],
  lastName: ["last name", "lastname", "last", "surname", "family name"],
  name: ["name", "full name", "fullname", "contact name"],
  company: ["company", "company name", "organization", "organisation", "business"],
};

/** Finds which column holds what, from the header row. Returns null when there's no email column. */
export function mapHeaders(header: string[]) {
  const clean = header.map((h) => h.trim().toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " "));
  const map: Partial<Record<Column, number>> = {};
  for (const [column, names] of Object.entries(HEADERS) as [Column, string[]][]) {
    const i = clean.findIndex((h) => names.includes(h));
    if (i >= 0) map[column] = i;
  }
  return map.email === undefined ? null : (map as Partial<Record<Column, number>> & { email: number });
}
