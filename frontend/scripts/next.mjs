// Runs the Next.js CLI with the settings from backend/.env, so there is only one .env file.
// Variables already set (for example by a hosting provider) win over the file.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const env = fileURLToPath(new URL("../../backend/.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
await import("next/dist/bin/next");
