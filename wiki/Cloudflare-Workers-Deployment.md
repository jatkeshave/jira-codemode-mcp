# Cloudflare Workers Deployment

`jira-codemode-mcp` includes `src/worker.ts` and `wrangler.jsonc` for deploying a remote Streamable HTTP MCP endpoint (`/mcp`) on Cloudflare Workers using `@cloudflare/codemode`'s `DynamicWorkerExecutor`.

## Prerequisites

- A Cloudflare account with **Workers Paid** access (required for Dynamic Worker Loaders)
- `pnpm` v12 installed locally (`pnpm install` includes `wrangler`)

## How Edge Isolation Works

On Cloudflare Workers, `src/worker.ts` replaces `NodeSandboxExecutor` with `DynamicWorkerExecutor` bound to `env.LOADER`:

- **`globalOutbound: null`**: Blocks `fetch()` and `connect()` inside the dynamically loaded isolate.
- **Host RPC Boundary**: Sandbox code calls `codemode.request(options)`, which dispatches via Workers RPC to the host Worker's `createJiraRequester(config)` proxy.
- **Zero Secret Leakage**: `JIRA_API_TOKEN`, `JIRA_ACCESS_TOKEN`, or `JIRA_PAT` live only in Worker secrets (`env`) and are never exposed to dynamic isolate bindings.

## Local Development with `.dev.vars`

Create a gitignored `.dev.vars` file for Wrangler local development (never commit `.dev.vars`; `.gitignore` and `.husky/pre-commit` block it):

```env
JIRA_BASE_URL=https://your-domain.atlassian.net
JIRA_EMAIL=you@example.com
JIRA_API_TOKEN=your-atlassian-api-token
JIRA_SPECS=platform,agile,jsm
JIRA_READ_ONLY=false
```

Start the local Worker:

```bash
pnpm exec wrangler dev
```

Your local Streamable HTTP endpoint listens on `http://127.0.0.1:8787/mcp`.

## Production Deployment

1. Store secrets in Cloudflare Workers (Basic Auth example):

   ```bash
   pnpm exec wrangler secret put JIRA_BASE_URL
   pnpm exec wrangler secret put JIRA_EMAIL
   pnpm exec wrangler secret put JIRA_API_TOKEN
   ```

   Or for OAuth 2.0 (3LO):

   ```bash
   pnpm exec wrangler secret put JIRA_CLOUD_ID
   pnpm exec wrangler secret put JIRA_ACCESS_TOKEN
   ```

2. Optional non-secret variables (`JIRA_SPECS`, `JIRA_READ_ONLY`, `JIRA_TIMEOUT_MS`, `JIRA_MAX_RETRIES`) can be configured in `wrangler.jsonc` under `vars` or as secrets.

3. Deploy to Cloudflare (production deployment stays manual; CI runs `pnpm exec wrangler deploy --dry-run` in `ci.yml` and `release.yml` to verify bundling only):

   ```bash
   pnpm exec wrangler deploy
   ```

See [docs/CI_CD.md](https://github.com/jatkeshave/jira-codemode-mcp/blob/main/docs/CI_CD.md) for the CI quality gate and release pipeline details.

## Connecting Remote Clients

Point MCP clients that support remote Streamable HTTP to your Worker URL (`https://<worker-name>.<subdomain>.workers.dev/mcp`). Protect public Worker endpoints with Cloudflare Access or an edge authorization gateway before exposing Jira access over the internet.
