# syntax=docker/dockerfile:1
# Build from the repository root: docker compose build notes-api
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

# Dependencies first, so code edits don't invalidate this layer.
COPY package.json package-lock.json ./
COPY apps/notes-api/package.json apps/notes-api/
COPY packages/contracts/package.json packages/contracts/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

# No build step: Node runs the TypeScript sources directly.
COPY packages packages
COPY apps/notes-api apps/notes-api

ENV ALMAKTAB_NOTES_HOST=0.0.0.0
USER node
EXPOSE 4100
# Not /health/ready: asking the database every 15 s would never let a Neon database sleep.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s \
  CMD wget -q -O /dev/null http://127.0.0.1:4100/health/live || exit 1
CMD ["node", "apps/notes-api/src/server.ts"]
