# Authentication Guide

`jira-codemode-mcp` supports three authentication modes for Jira Cloud and keeps credentials strictly on the host side of the sandbox boundary.

## Precedence Order

`parseJiraConfig()` in `src/jira/config.ts` selects authentication in this order:

1. **Basic Auth** (selected when `JIRA_EMAIL` or `JIRA_API_TOKEN` is set)
2. **OAuth 2.0 (3LO)** (selected when `JIRA_CLOUD_ID` is set)
3. **Bearer Personal Access Token (PAT)** (selected when `JIRA_PAT` or `JIRA_ACCESS_TOKEN` is set without `JIRA_CLOUD_ID`)

## Mode 1: Jira Cloud API Token (Basic Auth, Recommended)

Generate an Atlassian API token at <https://id.atlassian.com/manage-profile/security/api-tokens>.

```env
JIRA_BASE_URL=https://your-domain.atlassian.net
JIRA_EMAIL=you@example.com
JIRA_API_TOKEN=ATATT3x...
```

Header sent on host requests: `Authorization: Basic base64("<email>:<apiToken>")`.

## Mode 2: Atlassian OAuth 2.0 (3LO)

Use OAuth 2.0 when authenticating with an Atlassian Cloud ID and scoped Bearer access token:

```env
JIRA_CLOUD_ID=11111111-2222-3333-4444-555555555555
JIRA_ACCESS_TOKEN=eyJhbGciOi...
```

- Resolves the locked origin to `https://api.atlassian.com/ex/jira/<JIRA_CLOUD_ID>`.
- Sends `Authorization: Bearer <JIRA_ACCESS_TOKEN>`.
- `JIRA_CLOUD_ID` is validated to contain only `[A-Za-z0-9._-]` with no `..` segments.

## Mode 3: Bearer Personal Access Token (PAT)

```env
JIRA_BASE_URL=https://your-domain.atlassian.net
JIRA_PAT=your-personal-access-token
```

Header sent on host requests: `Authorization: Bearer <JIRA_PAT>`.

## URL Validation Rules

`JIRA_BASE_URL` is validated via Zod:

- Must use `https://` (`http://` is permitted **only** for `localhost` or `127.0.0.1` local test mocks).
- Must not include query parameters (`?`), hash fragments (`#`), or embedded `username:password@` credentials.
- Secret values (`JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_ACCESS_TOKEN`, `JIRA_PAT`) must not contain newline characters (`\r` or `\n`).

## Local `.env` Development & Safe Fallback

For local development inside this repository:

```bash
cp .env.example .env
```

- `loadEnvIfPresent()` checks `existsSync(targetPath)` before calling Node's native `process.loadEnvFile(targetPath)`.
- When invoked via `npx` or `pnx` from any directory without a `.env` file, `loadEnvIfPresent()` returns `false` cleanly without throwing `ENOENT`.
- Existing `process.env` variables (such as MCP client `env` blocks) always take precedence over `.env`.
- `.env`, `.env.*` (except `.env.example`), and `.dev.vars` are gitignored, blocked by `.husky/pre-commit`, and omitted from npm tarballs.

## Verifying Credentials with `--doctor`

Run `--doctor` to test authentication against `GET /rest/api/3/myself` and inspect enabled specs:

```bash
pnpm run doctor
# or without cloning:
JIRA_BASE_URL="https://your-domain.atlassian.net" \
JIRA_EMAIL="you@example.com" \
JIRA_API_TOKEN="ATATT3x..." \
npx -y @jatkeshave/jira-codemode-mcp --doctor
```

`--doctor` reports your Jira display name, account email, resolved origin, read-only status, endpoint count per enabled spec, and ready-to-paste client snippets.
