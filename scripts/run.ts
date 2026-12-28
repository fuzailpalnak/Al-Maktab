/** Running other programs for the deploy commands. */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { root, Stop } from "./settings.ts";

export function call(program: string, args: string[], input: string | undefined, show: boolean, cwd = root): SpawnSyncReturns<string> {
  const done = spawnSync(program, args, {
    cwd, encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024,
    stdio: [input === undefined ? "inherit" : "pipe", show ? "inherit" : "pipe", show ? "inherit" : "pipe"],
  });
  if ((done.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") throw new Stop(`${program} is not installed: see "Hosting" in README.md`);
  return done;
}
export function run(program: string, args: string[], input?: string, cwd?: string): void {
  if (call(program, args, input, true, cwd).status !== 0) throw new Stop(`Stopped: "${program} ${args.slice(0, 3).join(" ")}" failed, see above. It is safe to run this again.`);
}
/** What it prints, or null if it fails. */
export function ask(program: string, args: string[]): string | null {
  const done = call(program, args, undefined, false);
  return done.status === 0 ? done.stdout : null;
}

/** A new address can take some seconds to be known everywhere. */
export async function ready(url: string): Promise<boolean> {
  for (let tries = 0; tries < 6; tries++) {
    if (tries) await new Promise((done) => setTimeout(done, 5000));
    if (await fetch(`${url}/health/ready`, { signal: AbortSignal.timeout(30_000) }).then((r) => r.ok, () => false)) return true;
  }
  return false;
}
