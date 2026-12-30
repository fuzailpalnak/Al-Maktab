/** Puts the project online: `npm run deploy backends | website`. Backends on Vercel, website on Cloudflare. */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { google } from "./google.ts";
import { ask, call, ready, run } from "./run.ts";
import { need, NOTES_SECRETS, NOTES_SETTINGS, remember, root, Stop } from "./settings.ts";

const REGION = "sin1"; // Singapore, beside the databases
const VERCEL = ["--yes", "vercel@69.10.0"];

interface Backend { name: string; app: string; variables: string[]; remembered: string; settings: Record<string, string> }
const BACKENDS: Backend[] = [
  { name: "almaktab-library", app: "apps/api", variables: ["ALMAKTAB_API_DATABASE_URL"], remembered: "LIVE_LIBRARY_URL",
    settings: { ALMAKTAB_API_FILES_ROOT: "none", ALMAKTAB_API_DOCS: "false", ALMAKTAB_API_DB_POOL_MAX: "5" } },
  { name: "almaktab-notes", app: "apps/notes-api", variables: NOTES_SECRETS, remembered: "LIVE_NOTES_URL",
    settings: { ALMAKTAB_NOTES_TRUST_PROXY: "1", ALMAKTAB_NOTES_DB_POOL_MAX: "5", ...NOTES_SETTINGS } },
];

/** One file with the whole backend, in the folders Vercel takes as they are (its Build Output API). Answers with the folder. */
async function pack({ name, app, settings }: Backend): Promise<string> {
  const folder = resolve(root, "var/vercel", name), output = resolve(folder, ".vercel/output"), fn = resolve(output, "functions/index.func");
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(fn, { recursive: true });
  await build({
    entryPoints: [resolve(root, app, "src/vercel.ts")], outfile: resolve(fn, "index.mjs"),
    bundle: true, platform: "node", target: "node24", format: "esm", logLevel: "warning",
    external: ["@fastify/swagger", "@fastify/swagger-ui", "pg-native"], // never loaded there
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  });
  writeFileSync(resolve(fn, ".vc-config.json"), JSON.stringify({
    runtime: "nodejs24.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true,
    regions: [REGION], maxDuration: 60, environment: settings,
  }, null, 2));
  writeFileSync(resolve(output, "config.json"), JSON.stringify({ version: 3, routes: [{ src: "/(.*)", dest: "/index" }] }, null, 2));
  return folder;
}

async function backends(): Promise<void> {
  if (!ask("npx", [...VERCEL, "whoami"])) throw new Stop("Sign in to Vercel first: npx vercel login");
  for (const { variables } of BACKENDS) variables.forEach(need); // all of it, before the first one goes out
  for (const backend of BACKENDS) {
    const { name, variables, remembered } = backend, project = ["--project", name];
    const values = variables.map(need), folder = await pack(backend);
    if (!ask("npx", [...VERCEL, "project", "inspect", name])) run("npx", [...VERCEL, "project", "add", name]);
    // Handed over on stdin, so that the password shows nowhere; Vercel never shows it again either.
    for (const [i, variable] of variables.entries()) run("npx", [...VERCEL, "env", "add", variable, "--environment", "production", "--sensitive", "--force", "--yes", ...project], values[i]);
    const sent = call("npx", [...VERCEL, "deploy", "--prebuilt", "--prod", "--yes", ...project], undefined, false, folder);
    if (sent.status !== 0) throw new Stop(`${name} was not taken by Vercel:\n${sent.stderr}`);
    const url = await address(name, sent.stdout);
    if (!url) throw new Stop(`${name} was sent, but does not answer or cannot reach its database. Look at its logs on vercel.com.`);
    remember(remembered, url);
    console.log(`${name}: online and reading its database, ${url}`);
  }
}

/** The public address: the project's name, or something longer if another person has that name already. */
async function address(name: string, sent: string): Promise<string | null> {
  const deployment = /https:\/\/[a-z0-9-]+\.vercel\.app/.exec(sent)?.[0];
  const known = [["project", "inspect", name, "--json"], ...(deployment ? [["inspect", deployment, "--json"]] : [])]
    .map((args) => ask("npx", [...VERCEL, ...args]) ?? "").join("\n");
  const hosts = [...new Set([...known.matchAll(/[a-z0-9-]+\.vercel\.app/g)].map((m) => m[0]))].sort((a, b) => a.length - b.length);
  for (const host of hosts) if (await ready(`https://${host}`)) return `https://${host}`;
  return null;
}

function website(): void {
  const library = need("LIVE_LIBRARY_URL");
  if (!ask("npx", ["wrangler", "whoami"])?.includes("Account ID")) throw new Stop("Sign in to Cloudflare first: npx wrangler login");
  run("npm", ["run", "build", "-w", "@almaktab/web"]);
  run("npx", ["wrangler", "deploy", "--config", "apps/web/wrangler.jsonc", "--var", `LIBRARY_URL:${library}`]);
}

const part = process.argv[2];
try {
  if (part === "backends") await backends();
  else if (part === "website") website();
  else if (part === "google") await google();
  else if (part === "pack") for (const backend of BACKENDS) console.log(await pack(backend));
  else throw new Stop("npm run deploy backends | website | google (the backends there instead of on Vercel)");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
