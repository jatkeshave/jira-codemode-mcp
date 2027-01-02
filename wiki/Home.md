# `jira-codemode-mcp` Wiki

Welcome to the documentation wiki for **`jira-codemode-mcp`** — an **unofficial**, community-maintained Jira Cloud OpenAPI 3.0 MCP server (Platform v3, Software Agile, and Jira Service Management) powered by Cloudflare Code Mode (`@cloudflare/codemode`).

> **Disclaimer:** This is an independent open-source project. It is **not** created by, affiliated with, endorsed by, or sponsored by Atlassian or Cloudflare, and does not claim to be an official Atlassian or Cloudflare product.

## Overview

Traditional Jira MCP servers either wrap a handful of endpoints or register hundreds of individual tools, consuming **~300,000+ context tokens** before a single prompt runs. `jira-codemode-mcp` uses `openApiMcpServer()` from `@cloudflare/codemode/mcp` to expose **809 Jira Cloud endpoints across 561 paths** through two tools:

- **`search`**: Executes sandboxed JavaScript with `await codemode.spec()` to inspect paths, operations, parameters, and schemas on demand.
- **`execute`**: Executes sandboxed JavaScript with `await codemode.spec()` and `await codemode.request(...)` to run multi-step Jira queries, filters, and mutations via the host-side proxy.

Total MCP tool schema overhead stays at **~1.4k–1.5k tokens**.

## Companion Agent Skills

Pair `jira-codemode-mcp` with the two progressive-disclosure skills in [`jatkeshave/skills`](https://github.com/jatkeshave/skills):

- **`jira-cloud`**: Multi-API Platform v3, Software Agile, and Jira Service Management workflows (split `createmeta`, transition pre-checks, JQL pagination, Agile sprint chaining, JSM flows, and uploads).
- **`atlassian-adf`**: ADF `version: 1` schema validation, Platform v3 vs. JSM plain-string comment rules, and the standalone `adf-cli.mjs` validator/exporter.

```bash
npx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf
pnx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf
```

## Quick Links

- [Architecture and Code Mode](Architecture-and-Code-Mode) — Two-tool Code Mode loop, progressive companion skills (`jira-cloud` & `atlassian-adf`), Vite 8 + `pnpm` v12 workspace stack, and OAS3 spec namespacing
- [Atlassian Document Format Skill](Atlassian-Document-Format-Skill) — Companion `jira-cloud` and `atlassian-adf` skills (`jatkeshave/skills`), standalone `adf-cli.mjs` validator/exporter, OAS3 omissions, and ADF v1 traps
- [Authentication Guide](Authentication-Guide) — Basic Auth, OAuth 2.0 (3LO), Bearer PAT, `.env` safety, and `--doctor`
- [Client Setup Guides](Client-Setup-Guides) — `npx` and `pnx` configs for Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, and Antigravity
- [Cloudflare Workers Deployment](Cloudflare-Workers-Deployment) — `DynamicWorkerExecutor`, `wrangler.jsonc`, `.dev.vars`, and remote `/mcp` Streamable HTTP
- [Code Mode Recipes](Code-Mode-Recipes) — Practical `search` and `execute` snippets for JQL (`POST /rest/api/3/search/jql`), ADF v1, split `createmeta` -> create -> transition lifecycles, Agile sprints, and JSM queues
- [Security and Sandboxing](Security-and-Sandboxing) — Node 22+ `--permission` isolation, SSRF origin lock, and `--read-only` JQL allowlist
- [Contributing and Releasing](Contributing-and-Releasing) — Local dev workflow, quality gate, Release Please, and keyless OIDC CI/CD ([`docs/CI_CD.md`](https://github.com/jatkeshave/jira-codemode-mcp/blob/main/docs/CI_CD.md))

## Disclaimer & Trademarks

`jira-codemode-mcp` (`@jatkeshave/jira-codemode-mcp`) is an **unofficial, independent, community-maintained open-source project**. It is **not** created by, maintained by, affiliated with, authorized by, endorsed by, sponsored by, or officially connected to **Atlassian Pty Ltd**, **Atlassian Corporation**, or **Cloudflare, Inc.**, and does **not** claim to be an official Atlassian or Cloudflare product. All trademarks belong to their respective owners and are used solely to describe API compatibility.

This software is provided "as is" under the [MIT License](https://github.com/jatkeshave/jira-codemode-mcp/blob/main/LICENSE). See the full [Disclaimer & Trademarks](https://github.com/jatkeshave/jira-codemode-mcp#disclaimer--trademarks) section in the README.
