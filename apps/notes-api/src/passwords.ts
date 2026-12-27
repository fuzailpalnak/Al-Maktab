import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

const COST: ScryptOptions = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const derive = (password: string, salt: Buffer, cost: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password.normalize("NFKC"), salt, 32, cost, (e, key) => (e ? reject(e) : resolve(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16), key = await derive(password, salt, COST);
  return `scrypt$${COST.N}$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [, n, salt, key] = stored.split("$");
  const wanted = Buffer.from(key!, "base64");
  return timingSafeEqual(await derive(password, Buffer.from(salt!, "base64"), { ...COST, N: Number(n) }), wanted);
}
/** Compared with when there is no such person, so that the answer takes as long and tells nothing. */
export const NOBODY = await hashPassword(randomBytes(16).toString("hex"));
