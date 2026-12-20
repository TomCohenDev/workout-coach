FROM node:22-bookworm-slim AS build
# Compilers for better-sqlite3 when no prebuilt binary matches this Node version.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY web/package.json web/package-lock.json ./web/
RUN npm --prefix web ci
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
RUN npm run build && npm prune --omit=dev
RUN node -e "new (require('better-sqlite3'))(':memory:').prepare('select 1').get()"

FROM node:22-bookworm-slim
# Claude Code, run headless with the owner's own subscription token (saved in the app, or CLAUDE_CODE_OAUTH_TOKEN).
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
 && npm install -g @anthropic-ai/claude-code@2.1.333 && npm cache clean --force
ENV NODE_ENV=production DATA_DIR=/data PORT=8080 HOST=0.0.0.0 WEB_DIR=/app/web/dist
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/web/dist ./web/dist
COPY assets ./assets
COPY package.json ./
EXPOSE 8080
CMD ["node", "dist/index.js"]
