# `jira-codemode-mcp`

[![CI](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/ci.yml)
[![Security](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/security.yml/badge.svg)](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/security.yml)
[![npm version](https://img.shields.io/npm/v/%40jatkeshave%2Fjira-codemode-mcp)](https://www.npmjs.com/package/@jatkeshave/jira-codemode-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**Unofficial Jira Cloud OpenAPI 3.0 MCP server (Platform v3 + Software Agile + Jira Service Management) powered by Cloudflare Code Mode (`@cloudflare/codemode`).**

> [!IMPORTANT]
> **Unofficial Community Project:** `jira-codemode-mcp` (`@jatkeshave/jira-codemode-mcp`) is an independent, community-maintained open-source project. It is **not** created by, affiliated with, authorized by, endorsed by, sponsored by, or officially connected to **Atlassian** or **Cloudflare**, and does not claim to be an official Atlassian or Cloudflare product. See [Disclaimer & Trademarks](#disclaimer--trademarks) below.

Instead of flooding your LLM context window with hundreds of individual MCP tool schemas (~300,000+ tokens), `jira-codemode-mcp` exposes **809 Jira Cloud operations across 561 paths** behind just **two progressive-discovery tools** (`search` and `execute`, ~1,423 tokens total).

---

## Why Code Mode?

| Metric                  | Traditional One-Tool-Per-Endpoint MCP | `jira-codemode-mcp` (Code Mode)                                         |
| ----------------------- | ------------------------------------- | ----------------------------------------------------------------------- |
| Exposed MCP tools       | 800+ tool definitions                 | **2 tools** (`search`, `execute`)                                       |
| Context window overhead | ~300,000+ tokens upfront              | **~1,000 tokens** upfront                                               |
| Multi-step workflows    | Multiple LLM round-trips per call     | **Single `execute` script** (boards -> sprints -> JQL -> transform)     |
| Response projection     | Full custom-field bloat per issue     | **Filter/aggregate in sandbox** before returning to model               |
| Credential exposure     | Often coupled to server runtime       | **Zero-secret sandbox** (`env: {}`, no `fetch`, SSRF-locked host proxy) |

## Complete Jira Cloud OAS3 Coverage

Bundled, compacted, and schema-namespaced from official Atlassian OpenAPI 3.0 specs (`specs/manifest.json`):

| Spec ID    | Product                                                   | Paths   | Endpoints | Schemas   | Schema Prefix  | Tag Prefix   |
| ---------- | --------------------------------------------------------- | ------- | --------- | --------- | -------------- | ------------ |
| `platform` | Jira Cloud Platform REST API v3 (`/rest/api/3`)           | 433     | 629       | 1,048     | _(unprefixed)_ | `[Platform]` |
| `agile`    | Jira Software Agile REST API (`/rest/agile/1.0`)          | 78      | 105       | 66        | `Agile_`       | `[Agile]`    |
| `jsm`      | Jira Service Management REST API (`/rest/servicedeskapi`) | 50      | 75        | 117       | `Jsm_`         | `[JSM]`      |
| **Total**  | **All 3 specs (`platform,agile,jsm`)**                    | **561** | **809**   | **1,231** | —              | —            |

Overlapping schemas (`IssueBean`, `ErrorCollection`, `UserBean`, `PageBean`) are isolated by prefixing Agile (`Agile_*`) and JSM (`Jsm_*`) component definitions and `#/components/...` `$ref` pointers while preserving circular `$ref` structures (ADF nodes, nested beans) for `@cloudflare/codemode`.

---

## Benchmarks

Live tests on a Jira Cloud site (20 one-to-one parity checks + 18 multi-step workflows, benchmarked 2026-12-26) compared `@jatkeshave/jira-codemode-mcp@0.2.2` against `sooperset/mcp-atlassian@3.4.17` and Atlassian Official Remote MCP `v2/mcp` (schema measurement):

| Metric                                |                                                      Baseline | `jira-codemode-mcp@0.2.2` |              Change |
| :------------------------------------ | ------------------------------------------------------------: | ------------------------: | ------------------: |
| Upfront `tools/list` schema           | 18,761 tok (`mcp-atlassian` full) / 22,641 tok (Atlassian v2) |   **1,423 tok (2 tools)** | **−92.4% / −93.7%** |
| Tool calls across 16 shared workflows |                                                      75 calls |              **16 calls** |          **−78.7%** |
| Wall-clock time (no LLM think time)   |                                                        44.1 s |                **25.0 s** |          **−43.2%** |
| Response bytes across 16 workflows    |                                                      74,891 B |               **2,558 B** |          **−96.6%** |
| Modeled agent input tokens            |                                                     1,426,567 |                **27,531** |          **−98.1%** |

![Upfront MCP Context Overhead](./docs/assets/benchmark-upfront-context.svg)

See [`docs/BENCHMARKS.md`](./docs/BENCHMARKS.md) for the full methodology, SVG charts, single-call latency trade-offs (`+103 ms` median sandbox overhead on isolated reads), parity table (`P01`–`P20`), and workflow breakdown (`W01`–`W18`).

---

## Quick Start (`npx` & `pnx`)

Requires **Node.js `>=22.0.0`** (for Node.js `--permission` sandbox isolation and native `.env` loading). Zero native C++ build scripts are required at runtime, so `npx` and `pnx` run without build prompts.

```bash
# Run with npx
npx -y @jatkeshave/jira-codemode-mcp --help

# Run with pnpm v12 pnx (or pnpm dlx)
pnx @jatkeshave/jira-codemode-mcp --help
```

### Verify Jira Connectivity (`--doctor`)

Run `--doctor` with your Jira credentials to test `GET /rest/api/3/myself`, inspect enabled endpoint counts, and print client configuration snippets:

```bash
JIRA_BASE_URL="https://your-domain.atlassian.net" \
JIRA_EMAIL="you@example.com" \
JIRA_API_TOKEN="your-atlassian-api-token" \
npx -y @jatkeshave/jira-codemode-mcp --doctor
```

With `pnx`:

```bash
JIRA_BASE_URL="https://your-domain.atlassian.net" \
JIRA_EMAIL="you@example.com" \
JIRA_API_TOKEN="your-atlassian-api-token" \
pnx @jatkeshave/jira-codemode-mcp --doctor
```

---

## CLI Flags & Environment Variables

### CLI Flags

| Flag                 | Default              | Description                                                                                   |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------------- |
| `--transport <mode>` | `stdio`              | Transport mode: `stdio` or `http` (`StreamableHTTPServerTransport` on `127.0.0.1:<port>/mcp`) |
| `--port <number>`    | `3000`               | HTTP server port when `--transport http` is active                                            |
| `--specs <list>`     | `platform,agile,jsm` | Comma-separated Jira OpenAPI specs to load (`platform`, `agile`, `jsm`)                       |
| `--read-only`        | `false`              | Block mutating HTTP methods while allowing `GET`, `HEAD`, and safe read-only JQL `POST` paths |
| `--env-file <path>`  | `.env`               | Load environment variables from a file if present (never throws if absent)                    |
| `--doctor`           | `false`              | Validate auth via `GET /rest/api/3/myself`, report loaded spec stats, and exit                |
| `--version`, `-v`    | —                    | Print package version and exit                                                                |
| `--help`, `-h`       | —                    | Print CLI usage help and exit                                                                 |

### Environment Variables

| Variable            | Required    | Default              | Description                                                                                                     |
| ------------------- | ----------- | -------------------- | --------------------------------------------------------------------------------------------------------------- |
| `JIRA_BASE_URL`     | Basic / PAT | —                    | Jira site URL (e.g., `https://your-domain.atlassian.net`; `http://` allowed only for `localhost` / `127.0.0.1`) |
| `JIRA_EMAIL`        | Basic       | —                    | Atlassian account email for Basic authentication                                                                |
| `JIRA_API_TOKEN`    | Basic       | —                    | Atlassian API token for Basic authentication                                                                    |
| `JIRA_CLOUD_ID`     | OAuth       | —                    | Atlassian Cloud ID for OAuth 2.0 (3LO) (`https://api.atlassian.com/ex/jira/<cloudId>`)                          |
| `JIRA_ACCESS_TOKEN` | OAuth       | —                    | OAuth 2.0 (3LO) Bearer access token                                                                             |
| `JIRA_PAT`          | PAT         | —                    | Bearer Personal Access Token (PAT)                                                                              |
| `JIRA_SPECS`        | No          | `platform,agile,jsm` | Comma-separated specs to expose                                                                                 |
| `JIRA_READ_ONLY`    | No          | `false`              | Set `true` or `1` to enforce read-only mode                                                                     |
| `JIRA_TIMEOUT_MS`   | No          | `30000`              | Outbound Jira HTTP timeout in milliseconds                                                                      |
| `JIRA_MAX_RETRIES`  | No          | `2`                  | Max retry attempts on HTTP `429` / `503` honoring `Retry-After`                                                 |

---

## MCP Client Configuration

All clients can launch `jira-codemode-mcp` via `npx` or `pnx`. Pass `--read-only` or `--specs platform,agile` inside `args` whenever you want to restrict surface area.

<details>
<summary><strong>Claude Desktop</strong> (<code>claude_desktop_config.json</code>)</summary>

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token",
        "JIRA_SPECS": "platform,agile,jsm",
        "JIRA_READ_ONLY": "false"
      }
    }
  }
}
```

Or using `pnx` (`pnpm` v12):

```json
{
  "mcpServers": {
    "jira": {
      "command": "pnx",
      "args": ["@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Claude Code</strong> (<code>claude mcp add</code> or <code>.mcp.json</code>)</summary>

```bash
claude mcp add jira \
  -e JIRA_BASE_URL="https://your-domain.atlassian.net" \
  -e JIRA_EMAIL="you@example.com" \
  -e JIRA_API_TOKEN="your-atlassian-api-token" \
  -- npx -y @jatkeshave/jira-codemode-mcp
```

With `pnx`:

```bash
claude mcp add jira \
  -e JIRA_BASE_URL="https://your-domain.atlassian.net" \
  -e JIRA_EMAIL="you@example.com" \
  -e JIRA_API_TOKEN="your-atlassian-api-token" \
  -- pnx @jatkeshave/jira-codemode-mcp
```

</details>

<details>
<summary><strong>Cursor</strong> (<code>~/.cursor/mcp.json</code> or <code>.cursor/mcp.json</code>)</summary>

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp", "--read-only"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>VS Code</strong> (<code>.vscode/mcp.json</code>)</summary>

```json
{
  "servers": {
    "jira": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Windsurf</strong> (<code>~/.codeium/windsurf/mcp_config.json</code>)</summary>

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Antigravity</strong> (<code>~/.gemini/antigravity/mcp_config.json</code>)</summary>

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token",
        "JIRA_SPECS": "platform,agile,jsm"
      }
    }
  }
}
```

</details>

---

## Companion Agent Skills (`jira-cloud` & `atlassian-adf`)

Embedding full multi-API workflow playbooks and the Draft-04 Atlassian Document Format (ADF) JSON Schema directly inside MCP tool definitions would bloat upfront context and defeat Code Mode's **~1.4k–1.5k token** `tools/list` footprint. Atlassian's official Platform v3 OpenAPI 3.0 specification also leaves rich-text fields such as `Comment.body` and `IssueUpdateDetails.fields` untyped.

Two companion skills in [`jatkeshave/skills`](https://github.com/jatkeshave/skills) solve this with **progressive, on-demand disclosure**:

- [`jira-cloud`](https://github.com/jatkeshave/skills/tree/main/skills/jira-cloud): Multi-API Platform v3, Software Agile, and Jira Service Management workflows (split `createmeta` field discovery, transition screen pre-checks via `?expand=transitions.fields`, JQL token pagination, Agile sprint chaining, JSM request/queue flows, and multipart uploads).
- [`atlassian-adf`](https://github.com/jatkeshave/skills/tree/main/skills/atlassian-adf): ADF `version: 1` node/mark contracts for untyped OAS3 rich-text fields, Platform v3 ADF vs. JSM plain-string comment rules, `400 INVALID_INPUT` guardrails, and the standalone `adf-cli.mjs` validator/exporter.

### Install the Skills

Install both skills together into the current workspace or globally (`-g`) with `npx` or `pnx` (`pnpm` v12):

```bash
# Project-scoped install
npx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf
pnx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf

# Global install (-g) across workspaces
npx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf -g
pnx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf -g
```

- **Manual Client Installation**: If your MCP client does not use the `skills` CLI, copy [`skills/jira-cloud/`](https://github.com/jatkeshave/skills/tree/main/skills/jira-cloud) and [`skills/atlassian-adf/`](https://github.com/jatkeshave/skills/tree/main/skills/atlassian-adf) from [`jatkeshave/skills`](https://github.com/jatkeshave/skills) into your project or global skills folder (for example `.agents/skills/`, `.claude/skills/`, `~/.agents/skills/`, or `~/.gemini/antigravity/skills/`).

### Standalone ADF Validator & Exporter (`adf-cli.mjs`)

The skill bundles a self-contained CLI (`node <skill-dir>/scripts/adf-cli.mjs`) with zero external runtime dependencies—run it directly from any working directory to validate ADF `version: 1` payloads against the `@atlaskit/adf-schema` `full` JSON Schema (`http://go.atlassian.com/adf-json-schema`) or convert ADF to readable formats:

```bash
# Validate an ADF JSON file (or pipe via stdin; --json emits structured diagnostics)
node <skill-dir>/scripts/adf-cli.mjs validate payload.json --json
cat payload.json | node <skill-dir>/scripts/adf-cli.mjs

# Export ADF JSON to plain text, GitHub-flavored Markdown, or XSS-safe HTML
node <skill-dir>/scripts/adf-cli.mjs export issue-description.json --format markdown
node <skill-dir>/scripts/adf-cli.mjs export issue-description.json --format text
node <skill-dir>/scripts/adf-cli.mjs export issue-description.json --format html
```

See the [Atlassian Document Format Skill](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Atlassian-Document-Format-Skill) wiki page for endpoint mappings, schema sync details, and the top `400 INVALID_INPUT` traps.

---

## Local Development Workflow

This repository uses **Vite 8 (Rolldown + `vite-plugin-dts`)** and **`pnpm` v12** with centralized `catalog:` pins in [`pnpm-workspace.yaml`](./pnpm-workspace.yaml).

```bash
# 1. Install dependencies with pnpm v12 (never use npm or yarn)
pnpm install

# 2. Copy the committed template into an untracked local .env file
cp .env.example .env

# 3. Fill in your Jira credentials in .env, then verify connectivity
pnpm run doctor
```

> **Secret Hygiene:** `.env`, `.env.*` (except `.env.example`), `.dev.vars`, and `.npmrc` are ignored by `.gitignore`, rejected by `.husky/pre-commit`, checked by `pnpm run check:secrets`, and excluded from published npm packages. Never commit secret files.

### Scripts

```bash
pnpm run lint          # Biome check
pnpm run typecheck     # Strict TypeScript (tsc --noEmit)
pnpm test              # Vitest unit + MCP InMemoryTransport integration suite
pnpm run build         # Vite 8 Rolldown multi-entry build + dts + specs copy
pnpm run test:pack     # Pack .tgz, assert no .env inside, smoke-test npx & pnx
pnpm run validate:mcp  # Validate server.json against Official MCP Registry
```

### Releasing & Publishing

Releases are automated by [`.github/workflows/release.yml`](./.github/workflows/release.yml) using Release Please (`jira-codemode-ci-bot`), a Linux pre-publish smoke gate (`ubuntu-latest` on Node 22 and Node 24), and keyless OIDC publishing inside the `release` environment:

1. Merge Conventional Commits (`feat:`, `fix:`, etc.) to `main`.
2. Review and merge the Release Please PR (which runs `ci-gate` and `security-gate`).
3. The workflow tags `vX.Y.Z`, validates Linux Node 22 and Node 24, publishes to npm with `--provenance`, and publishes `server.json` to the Official MCP Registry.

See [`docs/CI_CD.md`](./docs/CI_CD.md) for pipeline diagrams, local `act` testing, `workflow_dispatch` re-publishing, and the manual `pnpm run release` fallback (WebAuthn/2FA).

---

## Cloudflare Workers Deployment

Deploy `jira-codemode-mcp` remotely over Streamable HTTP (`/mcp`) using `src/worker.ts`, `wrangler.jsonc`, and `DynamicWorkerExecutor` (Workers Dynamic Loader binding):

```bash
# Local dev secrets (gitignored, never committed)
cat <<'EOF' > .dev.vars
JIRA_BASE_URL=https://your-domain.atlassian.net
JIRA_EMAIL=you@example.com
JIRA_API_TOKEN=your-atlassian-api-token
EOF

pnpm exec wrangler dev

# Production deploy + Worker secrets
pnpm exec wrangler secret put JIRA_BASE_URL
pnpm exec wrangler secret put JIRA_EMAIL
pnpm exec wrangler secret put JIRA_API_TOKEN
pnpm exec wrangler deploy
```

See the [Cloudflare Workers Deployment wiki page](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Cloudflare-Workers-Deployment) for OAuth/PAT configuration and Workers Paid plan requirements.

---

## Security & Architecture Highlights

- **Node 22+ `--permission` Sandbox (`NodeSandboxExecutor`)**: Untrusted Code Mode scripts execute in a child process with `env: {}`, restricted read-only FS scope, zero write/child-process/worker permissions, heap cap, `fetch`/`WebSocket` removed, and a fresh `vm.createContext` compartment killed via `SIGKILL` on timeout.
- **SSRF Origin Locking**: `createJiraRequester` rejects absolute URLs, `//`, backslashes, control characters, and `..` traversal before calling `fetch`, keeping all requests locked to `resolveJiraOrigin(config.auth)`.
- **Safe Read-Only Mode (`--read-only` / `JIRA_READ_ONLY=true`)**: Blocks all mutating methods (`PUT`, `PATCH`, `DELETE`, mutating `POST`) while allowing `GET`, `HEAD`, and Jira Cloud v3's active read-only `POST` endpoints (`/rest/api/3/search/jql`, `/rest/api/3/search/id`, `/rest/api/3/search/approximate-count`, `/rest/api/3/jql/parse`, `/rest/api/3/jql/match`, `/rest/api/3/expression/evaluate`, `/rest/api/3/expression/analyse`).
- **Removed-Endpoint Enforcement**: Blocks removed Jira Cloud endpoints (`GET/POST /rest/api/3/search` and `POST /rest/api/3/expression/eval` under `CHANGE-2046`, plus monolithic `GET /rest/api/3/issue/createmeta` under `CHANGE-1304`) before network I/O with replacement guidance, and strips them from the OpenAPI spec exposed by `search`.
- **Automatic Jira Headers**: Injects `X-ExperimentalApi: opt-in` on `/rest/servicedeskapi/` requests and `X-Atlassian-Token: no-check` on Platform v3 and JSM multipart upload `POST` endpoints (issue attachments, avatar uploads, and JSM `attachTemporaryFile`).
- **MCP `stdio` Purity**: All server diagnostics write strictly to `stderr` so JSON-RPC frames on `stdout` stay uncorrupted.

---

## Documentation Wiki

Full guides live in [`wiki/`](./wiki) and mirror automatically to the [GitHub Wiki](https://github.com/jatkeshave/jira-codemode-mcp/wiki):

- [Architecture and Code Mode](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Architecture-and-Code-Mode)
- [Atlassian Document Format Skill](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Atlassian-Document-Format-Skill)
- [Authentication Guide](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Authentication-Guide)
- [Client Setup Guides](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Client-Setup-Guides)
- [Cloudflare Workers Deployment](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Cloudflare-Workers-Deployment)
- [Code Mode Recipes](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Code-Mode-Recipes)
- [Security and Sandboxing](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Security-and-Sandboxing)
- [Contributing and Releasing](https://github.com/jatkeshave/jira-codemode-mcp/wiki/Contributing-and-Releasing)

## Disclaimer & Trademarks

- **No Affiliation or Endorsement:** `jira-codemode-mcp` (`@jatkeshave/jira-codemode-mcp`) is an **unofficial, independent, community-maintained open-source project**. It is **not** created by, maintained by, affiliated with, associated with, authorized by, endorsed by, sponsored by, or in any way officially connected with **Atlassian Pty Ltd**, **Atlassian Corporation**, **Cloudflare, Inc.**, or any of their subsidiaries or affiliates. This project does **not** claim to be an official Atlassian or Cloudflare product or service.
- **Trademarks:** "Atlassian", "Jira", "Jira Cloud", "Jira Software", "Jira Service Management", and "Atlassian Document Format (ADF)" are trademarks or registered trademarks of Atlassian Pty Ltd / Atlassian Corporation. "Cloudflare" and "Cloudflare Workers" are trademarks or registered trademarks of Cloudflare, Inc. All product names, trademarks, and registered trademarks are the property of their respective owners and are used solely for nominative identification to describe API compatibility and interoperability.
- **Public APIs, OpenAPI Specifications & Schemas:** This server interoperates strictly with publicly documented Jira Cloud REST APIs using credentials supplied directly by the user. For local offline discovery, the repository bundles compacted derivatives of publicly published Atlassian OpenAPI 3.0 specifications (`developer.atlassian.com`). All rights in those upstream specifications remain with their respective owners, and Atlassian makes no representation regarding the accuracy, completeness, or currency of bundled derivatives.
- **User Responsibility & Terms of Service:** You are solely responsible for safeguarding your own Atlassian credentials (API tokens, OAuth tokens, PATs), configuring appropriate permissions (including `--read-only` / `JIRA_READ_ONLY=true` where needed), respecting API rate limits, and ensuring your usage complies with Atlassian's Cloud Terms of Service, Developer Terms, and Acceptable Use Policy.
- **No Warranty:** This software is provided "as is", without warranty of any kind, express or implied, under the [MIT License](./LICENSE). The maintainers are not liable for any data modification, loss, service disruption, or third-party account actions resulting from its use.

## License

[MIT](./LICENSE) © 2026 `jatkeshave`

---

> **Disclaimer:** `jira-codemode-mcp` is an unofficial, independent open-source project and is **not** affiliated with, endorsed by, sponsored by, or an official product of Atlassian or Cloudflare. All trademarks belong to their respective owners.
