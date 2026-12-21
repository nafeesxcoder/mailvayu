// Runs the sending worker on its own: npm run worker. In production run one or more of these next to the app.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const env = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const { startWorker } = await import("../src/sending/worker.ts");
const stop = startWorker({ everyMs: Number(process.env.WORKER_IDLE_MS ?? 2000) });
console.log("Sending worker running. Press Ctrl+C to stop.");
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await stop(); process.exit(0); });
