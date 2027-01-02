# Security and Sandboxing

Running arbitrary LLM-generated JavaScript against a Jira API server introduces three primary risks: credential exfiltration, arbitrary outbound network calls (SSRF), and unintended write mutations. `jira-codemode-mcp` isolates all three layers.

## 1. Zero-Secret Code Execution Sandbox

### Local CLI (`NodeSandboxExecutor`)

`src/executors/node-sandbox-executor.ts` and `src/executors/sandbox-runner.ts` execute untrusted scripts in a dedicated Node.js subprocess:

- **Node.js 22+ Permission Model**: Spawned with `--permission`, minimal `--allow-fs-read` limited only to loading the runner itself, and **zero** filesystem write, child-process, or worker-thread permissions.
- **Empty Environment (`env: {}`)**: Host variables (`JIRA_API_TOKEN`, `JIRA_ACCESS_TOKEN`, `JIRA_PAT`, `HOME`, etc.) are stripped before child creation.
- **Network APIs Removed**: `globalThis.fetch` and `globalThis.WebSocket` are deleted inside the runner.
- **Isolated `vm.createContext` Compartment**: Guest code sees only standard JavaScript built-ins, captured `console` (`log`/`warn`/`error`), and IPC-proxied provider callables (`codemode.*`). `process`, `require`, `import()`, `fs`, `net`, and `http` are absent.
- **Resource & Timeout Bounds**: Enforces `--max-old-space-size` and terminates runaway loops (such as `while (true) {}`) via `SIGKILL` after `timeoutMs` (default `30_000` ms).

### Cloudflare Workers (`DynamicWorkerExecutor`)

When deployed via `src/worker.ts`, `@cloudflare/codemode`'s `DynamicWorkerExecutor` runs untrusted code in an ephemeral V8 isolate with `globalOutbound: null`, preventing direct network connections from isolate code.

## 2. SSRF Origin Locking

`createJiraRequester` (`src/jira/client.ts`) validates every `codemode.request({ path })` argument before invoking `fetch`:

- Rejects empty strings, ASCII control characters, `#`, backslashes (`\`), and `%5c`.
- Rejects scheme-qualified URLs (`http://`, `https://`, `file://`, etc.), protocol-relative URLs (`//`), and paths not starting with `/`.
- Percent-decodes each segment and blocks `.`, `..`, and nested `/` or `\` segments so path traversal cannot escape `resolveJiraOrigin(config.auth)`.
- Preserves any configured base path prefix (such as `https://api.atlassian.com/ex/jira/<cloudId>`) cleanly.

## 3. Read-Only Mode (`--read-only` / `JIRA_READ_ONLY=true`) & Deprecated-Endpoint Guard

Removed Jira Cloud endpoints (`GET/POST /rest/api/3/search` and `POST /rest/api/3/expression/eval` under Atlassian `CHANGE-2046`, plus monolithic `GET /rest/api/3/issue/createmeta` under Atlassian `CHANGE-1304`) are blocked in **all** modes before network I/O with explicit replacement guidance, and stripped from compacted/merged OpenAPI specs returned by `search`.

When read-only mode is enabled:

- `GET` and `HEAD` requests are allowed (except removed endpoints).
- `PUT`, `PATCH`, `DELETE`, and mutating `POST` requests are rejected before network I/O.
- Seven non-mutating `POST` endpoints are explicitly allowlisted in `SAFE_READ_ONLY_POST_PATHS`:
  - `/rest/api/3/search/jql`
  - `/rest/api/3/search/id`
  - `/rest/api/3/search/approximate-count`
  - `/rest/api/3/jql/parse`
  - `/rest/api/3/jql/match`
  - `/rest/api/3/expression/evaluate`
  - `/rest/api/3/expression/analyse`

## 4. `stdio` Transport Purity & Package Hygiene

- **Stdout Guard**: MCP `stdio` frames travel over `stdout`; all server logs and errors write exclusively to `stderr`.
- **Tarball Allowlist**: `package.json#files` (`["dist", "server.json", "README.md", "LICENSE"]`) guarantees local `.env` or `.dev.vars` files are never packed into npm releases (`scripts/smoke-pack.ts` asserts `.env` absence on every CI run).
- **Pre-Commit Hook**: `.husky/pre-commit` aborts any commit with staged `.env`, `.env.*` (other than `.env.example`), or `.dev.vars` files.
