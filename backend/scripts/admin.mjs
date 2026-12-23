// Makes a user a platform admin: npm run admin -- grant you@example.com   (or: revoke)
import pg from "pg";

const [action, email, plan] = process.argv.slice(2);
const PLANS = ["trial", "starter", "growth", "pro", "max"];
if (!["grant", "revoke", "plan"].includes(action) || !email || (action === "plan" && !PLANS.includes(plan))) {
  console.error("Usage: npm run admin -- grant|revoke <email>\n       npm run admin -- plan <owner email> trial|starter|growth|pro|max");
  process.exit(1);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
if (action === "plan") {
  const { rowCount } = await client.query("update workspaces set plan = $1, billing_status = 'manual' where id in (select m.workspace_id from members m join users u on u.id = m.user_id where u.email = $2 and m.role = 'owner')", [plan, email.trim().toLowerCase()]);
  await client.end();
  if (!rowCount) { console.error("No workspace is owned by that email."); process.exit(1); }
  console.log(`${email}'s workspace is now on the ${plan} plan.`);
  process.exit(0);
}
const { rowCount } = await client.query("update users set is_platform_admin = $1 where email = $2 and (email_verified_at is not null or not $1)", [action === "grant", email.trim().toLowerCase()]);
await client.end();
if (!rowCount) { console.error("No confirmed account has that email. Register and confirm it first."); process.exit(1); }
console.log(action === "grant" ? `${email} is now a platform admin.` : `${email} is no longer a platform admin.`);
