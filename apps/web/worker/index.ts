/// <reference types="@cloudflare/workers-types" />
/**
 * The website on Cloudflare. Its files are served without this code; only /v1 comes here
 * and is passed on to the library API, so the browser sees one address. In Docker, nginx.conf does the same.
 */
interface Env { LIBRARY_URL: string }

const refuse = (statusCode: number, error: string, message: string, headers: HeadersInit = {}) =>
  Response.json({ statusCode, error, message }, { status: statusCode, headers: { "cache-control": "no-store", ...headers } });

export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") return refuse(405, "Method Not Allowed", "The library is read-only", { allow: "GET, HEAD" });
    const { pathname, search } = new URL(request.url);
    try {
      return await fetch(new Request(env.LIBRARY_URL + pathname + search, request));
    } catch {
      return refuse(502, "Bad Gateway", "The library cannot be reached. Try again in a moment.");
    }
  },
} satisfies ExportedHandler<Env>;
