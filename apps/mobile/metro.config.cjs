const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
/** Shamela lets no other website read it, so a browser asks here. A phone asks Shamela itself. */
async function shamela(request, response) {
  try {
    const reply = await fetch(`https://shamela.ws${request.url.slice("/shamela".length)}`);
    response.writeHead(reply.status, { "content-type": reply.headers.get("content-type") ?? "text/plain" });
    response.end(await reply.text());
  } catch { response.writeHead(502).end(); }
}
// SQLite in a browser, which we use only to try the app out: it needs its wasm file and these headers
config.resolver.assetExts.push("wasm");
config.server.enhanceMiddleware = (middleware) => (request, response, next) => {
  response.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (request.url.startsWith("/shamela/")) return void shamela(request, response);
  return middleware(request, response, next);
};
module.exports = config;
