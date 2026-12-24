// Files attached to emails, like in Gmail: the limits, the file types mail providers refuse, and a campaign's
// files ready for sending.
import { asc, eq } from "drizzle-orm";
import { db } from "./db/index.ts";
import { campaignFiles } from "./db/schema.ts";

export const MAX_FILES = 10;
/** 15 MB in total. Once encoded for email this stays under Gmail's, Outlook's and Yahoo's limits. */
export const MAX_TOTAL = 15 * 1024 * 1024;
// Programs and scripts: Gmail, Outlook and Yahoo refuse them, and sending them gets an email ID flagged.
const BLOCKED = /\.(ade|adp|apk|appx|appxbundle|bat|cab|chm|cmd|com|cpl|dll|dmg|exe|hta|ins|isp|iso|jar|js|jse|lib|lnk|mde|msc|msi|msix|msp|mst|nsh|pif|ps1|scr|sct|shb|sys|vb|vbe|vbs|vxd|wsc|wsf|wsh)$/i;

export type Attachment = { filename: string; contentType: string; content: Buffer };
export type FileInfo = { id: string; filename: string; contentType: string; size: number };

/** Just the file's own name: no folders or control characters, at most 150 characters. */
export function safeName(name: string) {
  const base = String(name).split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f"<>]/g, "").trim().slice(-150) || "attachment";
}

/** Reads uploaded files, or says in words why they can't be attached. `before` counts files attached earlier. */
export async function readFiles(input: unknown, before = { count: 0, size: 0 }): Promise<{ files: Attachment[]; error?: undefined } | { error: string; files?: undefined }> {
  const uploads = (Array.isArray(input) ? input : []).filter((f): f is File => f instanceof File && f.size > 0);
  if (before.count + uploads.length > MAX_FILES) return { error: `Attach up to ${MAX_FILES} files to one email.` };
  if (uploads.reduce((t, f) => t + f.size, before.size) > MAX_TOTAL) return { error: "Attachments can be up to 15 MB in total." };
  const files: Attachment[] = [];
  for (const f of uploads) {
    const filename = safeName(f.name);
    if (BLOCKED.test(filename)) return { error: `${filename} can’t be attached: Gmail, Outlook and Yahoo block programs and scripts.` };
    files.push({ filename, contentType: (f.type || "application/octet-stream").slice(0, 100), content: Buffer.from(await f.arrayBuffer()) });
  }
  return { files };
}

/** A campaign's files, ready for nodemailer. */
export async function campaignAttachments(campaignId: string): Promise<Attachment[]> {
  const rows = await db.select({ filename: campaignFiles.filename, contentType: campaignFiles.contentType, content: campaignFiles.data })
    .from(campaignFiles).where(eq(campaignFiles.campaignId, campaignId)).orderBy(asc(campaignFiles.createdAt));
  return rows.map((r) => ({ ...r, content: Buffer.from(r.content) }));
}
