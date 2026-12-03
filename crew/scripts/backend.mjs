// node scripts/backend.mjs            [--env-file <path>]   ArtCraft API on http://localhost:12345
// node scripts/backend.mjs --check    [--env-file <path>]   which settings are unset (read-only, names only)
//
// Runs storyteller-web from the studio folder with the settings in the env file at
// backend_env_file: in automation/paths.yaml (see crew/.env.backend.example). They're passed as
// environment variables, which the server uses over its config files.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fail, readEnv, readPathSetting, resolveEnvFile } from "../../automation/env-file.mjs";

const CREW_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_DIR = join(CREW_DIR, "..");
const EXAMPLE = join(CREW_DIR, ".env.backend.example");

const args = process.argv.slice(2);
const option = args.indexOf("--env-file");
const explicitPath = option >= 0 ? args[option + 1] : undefined;
if (option >= 0 && !explicitPath) fail("--env-file needs a path.");
if (!explicitPath && !readPathSetting("backend_env_file")) {
  fail("no backend_env_file: in automation/paths.yaml. Copy crew/.env.backend.example to a file outside the repo, fill it in, and run `node scripts/backend.mjs --env-file <path>` in crew once.");
}
const envFile = resolveEnvFile("backend_env_file", explicitPath);

const keysIn = (file) => [...new Set([...readFileSync(file, "utf8").matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1]))];
const settings = Object.fromEntries(keysIn(envFile).map((key) => [key, readEnv(envFile, key)]).filter(([, value]) => value));
const unset = keysIn(EXAMPLE).filter((key) => !settings[key]);
console.log(`Backend settings: ${envFile}`);
if (unset.length) fail(`unset in the backend env file: ${unset.join(", ")}`);

if (args.includes("--check")) {
  console.log("Every backend setting in crew/.env.backend.example is set.");
} else {
  const server = spawn("cargo", ["run", "-p", "storyteller-web"], {
    cwd: REPO_DIR,
    stdio: "inherit",
    env: { ...process.env, ...settings, SQLX_OFFLINE: "true" },
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
  server.on("error", (err) => fail(err.message));
  server.on("exit", (code) => process.exit(code ?? 1));
}
