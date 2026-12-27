# syntax=docker/dockerfile:1
# Build from the repository root: docker compose build library-api
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

# Dependencies first, so code edits don't invalidate this layer.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/reading/package.json packages/reading/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

# No build step: Node runs the TypeScript sources directly.
COPY packages packages
COPY apps/api apps/api

ENV ALMAKTAB_API_HOST=0.0.0.0 ALMAKTAB_API_FILES_ROOT=/data
USER node
EXPOSE 4000
# Not /health/ready: asking the database every 15 s would never let a Neon database sleep.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s \
  CMD wget -q -O /dev/null http://127.0.0.1:4000/health/live || exit 1
CMD ["node", "apps/api/src/server.ts"]
