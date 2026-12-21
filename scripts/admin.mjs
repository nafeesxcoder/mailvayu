// Makes a user a platform admin: npm run admin -- grant you@example.com   (or: revoke)
import pg from "pg";

const [action, email] = process.argv.slice(2);
if (!["grant", "revoke"].includes(action) || !email) { console.error("Usage: npm run admin -- grant|revoke <email>"); process.exit(1); }
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rowCount } = await client.query("update users set is_platform_admin = $1 where email = $2 and (email_verified_at is not null or not $1)", [action === "grant", email.trim().toLowerCase()]);
await client.end();
if (!rowCount) { console.error("No confirmed account has that email. Register and confirm it first."); process.exit(1); }
console.log(action === "grant" ? `${email} is now a platform admin.` : `${email} is no longer a platform admin.`);
