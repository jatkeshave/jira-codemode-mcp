# syntax=docker/dockerfile:1

FROM node:25-slim AS base
ENV COREPACK_ENABLE_STRICT=0
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json vite.config.ts ./
COPY src ./src
COPY specs ./specs
RUN pnpm run build

FROM base AS prod-deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node:25-slim AS runtime
LABEL org.opencontainers.image.title="jira-codemode-mcp" \
      org.opencontainers.image.description="Complete Jira Cloud OpenAPI 3.0 (Platform, Agile & JSM) MCP server powered by Cloudflare Code Mode" \
      org.opencontainers.image.source="https://github.com/jatkeshave/jira-codemode-mcp" \
      org.opencontainers.image.licenses="MIT" \
      io.modelcontextprotocol.server.name="io.github.jatkeshave/jira-codemode-mcp"

WORKDIR /app
ENV NODE_ENV=production

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json server.json LICENSE README.md ./

RUN chown -R node:node /app
USER node

ENTRYPOINT ["node", "dist/cli.js"]
