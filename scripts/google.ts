/** The other home for the backends, in place of Vercel: Google Cloud Run. Needs a card, but has no rule against earning money. */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ask, call, ready, run } from "./run.ts";
import { need, NOTES_SECRETS, NOTES_SETTINGS, remember, root, Stop } from "./settings.ts";

const REGION = "asia-southeast1"; // Singapore, beside the databases
const ACCOUNT = "almaktab-run", REPOSITORY = "almaktab";
const APIS = ["run", "artifactregistry", "secretmanager", "iam"].map((name) => `${name}.googleapis.com`);

export async function google(): Promise<void> {
  const project = need("GOOGLE_PROJECT");
  const on = ["--project", project, "--quiet"];
  if (!ask("gcloud", ["auth", "print-access-token"])) throw new Stop("Sign in to Google first: gcloud auth login");
  if (!ask("gcloud", ["projects", "describe", project])) throw new Stop(`Google does not know the project ${project}, or it is not yours`);
  run("gcloud", ["services", "enable", ...APIS, ...on]);

  const place = ["--location", REGION, ...on];
  if (!ask("gcloud", ["artifacts", "repositories", "describe", REPOSITORY, ...place])) {
    run("gcloud", ["artifacts", "repositories", "create", REPOSITORY, "--repository-format", "docker", ...place]);
  }
  // Half a GB of images is free: keep only the last two of each.
  const policy = resolve(root, "var/image-cleanup.json");
  mkdirSync(resolve(root, "var"), { recursive: true });
  writeFileSync(policy, JSON.stringify([
    { name: "delete-old", action: { type: "Delete" }, condition: { tagState: "any" } },
    { name: "keep-two", action: { type: "Keep" }, mostRecentVersions: { keepCount: 2 } },
  ]));
  run("gcloud", ["artifacts", "repositories", "set-cleanup-policies", REPOSITORY, "--policy", policy, "--no-dry-run", ...place]);
  rmSync(policy);

  // The backends run as a user that may read their secrets and nothing else in the project.
  const runner = `${ACCOUNT}@${project}.iam.gserviceaccount.com`;
  if (!ask("gcloud", ["iam", "service-accounts", "describe", runner, ...on])) run("gcloud", ["iam", "service-accounts", "create", ACCOUNT, ...on]);

  const host = `${REGION}-docker.pkg.dev`, tag = new Date().toISOString().slice(0, 19).replaceAll(/\D/g, "");
  run("gcloud", ["auth", "configure-docker", host, "--quiet"]);

  const parts = [
    { name: "almaktab-library", file: "apps/api/Dockerfile", port: 4000, variables: ["ALMAKTAB_API_DATABASE_URL"], remembered: "LIVE_LIBRARY_URL", settings: ["--set-env-vars", "ALMAKTAB_API_FILES_ROOT=none"] },
    { name: "almaktab-notes", file: "apps/notes-api/Dockerfile", port: 4100, variables: NOTES_SECRETS, remembered: "LIVE_NOTES_URL", settings: ["--set-env-vars", ["ALMAKTAB_NOTES_TRUST_PROXY=1", ...Object.entries(NOTES_SETTINGS).map(([k, v]) => `${k}=${v}`)].join(",")] },
  ];
  for (const part of parts) {
    const secrets = part.variables.map((v) => { const name = `${part.name}-${v.replace(/^ALMAKTAB_(API|NOTES)_/, "").replace("DATABASE_URL", "database").replaceAll("_", "-").toLowerCase()}`; return `${v}=${name}:${secret(name, need(v), runner, on)}`; });
    const image = `${host}/${project}/${REPOSITORY}/${part.name}:${tag}`;
    run("docker", ["build", "--platform", "linux/amd64", "-f", part.file, "-t", image, "."]);
    run("docker", ["push", image]);
    ask("docker", ["image", "rm", image]);
    // One small instance at most, none when nobody asks: that is what keeps this free.
    run("gcloud", ["run", "deploy", part.name, "--image", image, "--region", REGION, "--port", String(part.port), "--service-account", runner,
      "--set-secrets", secrets.join(","), ...part.settings,
      "--cpu", "1", "--memory", "512Mi", "--min-instances", "0", "--max-instances", "1", "--cpu-throttling", "--allow-unauthenticated", ...on]);
    const url = ask("gcloud", ["run", "services", "describe", part.name, "--region", REGION, "--format", "value(status.url)", ...on])?.trim();
    if (!url?.startsWith("https://")) throw new Stop(`${part.name} has no address`);
    if (!await ready(url)) throw new Stop(`${part.name} is at ${url}, but does not answer or cannot reach its database. Look at its logs in the Google Cloud console.`);
    remember(part.remembered, url);
    console.log(`${part.name}: online and reading its database, ${url}`);
  }
}

/** Keeps a connection string in Google's Secret Manager. Answers with the version that holds this value. */
function secret(name: string, value: string, reader: string, on: string[]): string {
  if (!ask("gcloud", ["secrets", "describe", name, ...on])) run("gcloud", ["secrets", "create", name, "--replication-policy", "automatic", ...on]);
  if (ask("gcloud", ["secrets", "versions", "access", "latest", "--secret", name, ...on]) !== value) run("gcloud", ["secrets", "versions", "add", name, "--data-file", "-", ...on], value);
  if (call("gcloud", ["secrets", "add-iam-policy-binding", name, "--member", `serviceAccount:${reader}`, "--role", "roles/secretmanager.secretAccessor", ...on], undefined, false).status !== 0) {
    throw new Stop(`The backend was not allowed to read the secret ${name}. A new account can take a minute to be known: run this again.`);
  }
  const latest = ask("gcloud", ["secrets", "versions", "describe", "latest", "--secret", name, "--format", "value(name)", ...on])?.trim().split("/").at(-1);
  if (!latest) throw new Stop(`The secret ${name} has no version`);
  return latest;
}
