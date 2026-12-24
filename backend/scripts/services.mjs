// Local development services: PostgreSQL and the test inbox. Keep this running next to "npm run dev".
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startInbox } from "./inbox.mjs";
import { runMigrations } from "./migrate.mjs";

const root = new URL("../", import.meta.url);
if (!existsSync(new URL(".env", root))) { console.error("No .env file. Copy .env.example to .env and set a password in DATABASE_URL."); process.exit(1); }
process.loadEnvFile(fileURLToPath(new URL(".env", root)));

const url = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname)) { console.error("DATABASE_URL points to a remote database, so there is no local one to start."); process.exit(1); }
const dir = fileURLToPath(new URL(".data/postgres", root));
const name = url.pathname.slice(1);

const pg = new EmbeddedPostgres({
  databaseDir: dir, port: Number(url.port || 5432), user: url.username, password: decodeURIComponent(url.password), persistent: true,
  authMethod: "scram-sha-256", initdbFlags: ["--encoding=UTF8", "--locale=C"], postgresFlags: ["-c", "listen_addresses=localhost"],
  onLog: () => {}, onError: (e) => { const s = String(e ?? ""); if (/FATAL|PANIC|could not/.test(s)) console.error(s.trim()); },
});

if (!existsSync(`${dir}/PG_VERSION`)) { console.log("Setting up PostgreSQL for the first time…"); await pg.initialise(); }
await pg.start();
const client = pg.getPgClient();
await client.connect();
const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [name]);
await client.end();
if (!rowCount) await pg.createDatabase(name);
await runMigrations(process.env.DATABASE_URL);
// A local IMAP mailbox (user sales@mailvanta.test, password test) that the test inbox can write replies into.
const { createRequire } = await import("node:module");
const hoodiecrow = createRequire(import.meta.url)("hoodiecrow-imap");
const imap = hoodiecrow({ plugins: ["SPECIAL-USE", "MOVE", "UIDPLUS"], users: { "sales@mailvanta.test": { password: "test" } }, storage: { INBOX: { messages: [] }, "": { separator: "/", folders: { Sent: { "special-use": "\\Sent", messages: [] }, Drafts: { "special-use": "\\Drafts", messages: [] }, Archive: { "special-use": "\\Archive", messages: [] }, Spam: { "special-use": "\\Junk", messages: [] }, Trash: { "special-use": "\\Trash", messages: [] } } } } });
await new Promise((ok) => imap.listen(1143, "127.0.0.1", ok));
const inbox = await startInbox({ smtpPort: 1025, webPort: 8025, reply: { port: 1143, user: "sales@mailvanta.test", pass: "test" } });
// The sending worker, so campaigns go out locally without a third terminal.
const { startWorker } = await import("../src/sending/worker.ts");
const stopWorker = startWorker();
console.log(`PostgreSQL ready on port ${url.port}\nTest inbox:  http://localhost:8025\nTest mailbox (IMAP): localhost:1143, sales@mailvanta.test / test\nSending worker running.\nPress Ctrl+C to stop.`);

for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await stopWorker(); await inbox.stop(); await pg.stop(); process.exit(0); });
