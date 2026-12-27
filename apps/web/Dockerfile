# syntax=docker/dockerfile:1
# Build from the repository root: docker compose build web
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/reading/package.json packages/reading/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund -w @almaktab/web -w @almaktab/contracts
COPY packages packages
COPY apps/web apps/web
RUN npm run build -w @almaktab/web

FROM nginx:alpine
COPY apps/web/nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
ENV ALMAKTAB_WEB_API=http://library-api:4000 NGINX_ENVSUBST_FILTER=ALMAKTAB_
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
