import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export interface Person { google: string; email: string; name: string }
/** Google's side of signing in; tests put their own in its place. */
export interface Google {
  /** Where someone chooses their account. Google sends them back to `redirect`, with `state`. */
  page(state: string, redirect: string): string;
  /** Who it was, for the code that came back with them. */
  person(code: string, redirect: string): Promise<Person>;
}

export function realGoogle(id: string, secret: string): Google {
  return {
    page: (state, redirect) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: id, redirect_uri: redirect, response_type: "code", scope: "openid email profile", prompt: "select_account", state,
    })}`,
    async person(code, redirect) {
      const reply = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", signal: AbortSignal.timeout(10_000),
        body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: "authorization_code" }),
      });
      const { id_token, error } = await reply.json() as { id_token?: string; error?: string };
      if (!reply.ok || !id_token) throw new Error(`Google refused the code: ${error ?? reply.status}`);
      // it comes straight from Google over https, so its signature need not be checked again (OpenID Connect Core 3.1.3.7)
      const said = JSON.parse(Buffer.from(id_token.split(".")[1]!, "base64url").toString()) as { iss: string; aud: string; exp: number; sub: string; email?: string; name?: string };
      if (!["https://accounts.google.com", "accounts.google.com"].includes(said.iss) || said.aud !== id || said.exp * 1000 < Date.now() || !said.sub) throw new Error("Google's answer is not for this app");
      return { google: said.sub, email: said.email ?? "", name: said.name ?? "" };
    },
  };
}

/** Notes to ourselves that travel through a browser: nobody else can read, change or make one, and they soon expire. */
export function sealer(secret: string) {
  const key = Buffer.from(hkdfSync("sha256", secret, "", "almaktab sign-in", 32));
  return {
    seal(kind: string, content: object, seconds: number): string {
      const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(kind));
      const text = Buffer.concat([cipher.update(JSON.stringify({ ...content, until: Date.now() + seconds * 1000 })), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), text]).toString("base64url");
    },
    open<T>(kind: string, sealed: string): T | null {
      try {
        const all = Buffer.from(sealed, "base64url"), decipher = createDecipheriv("aes-256-gcm", key, all.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(kind)).setAuthTag(all.subarray(12, 28));
        const content = JSON.parse(Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]).toString()) as T & { until: number };
        return content.until > Date.now() ? content : null;
      } catch { return null; }
    },
  };
}

const HOME = String.raw`(127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})`;
const TESTING = [/^http:\/\/localhost:\d+\/account$/, new RegExp(`^exp:\\/\\/${HOME}:\\d+\\/--\\/account$`)];
/** Only our own app may be handed a sign-in; while testing also a browser on this computer, and Expo Go in a home network. */
export const mayReturn = (back: string, testing: boolean) => back === "almaktab://account" || testing && TESTING.some((t) => t.test(back));
