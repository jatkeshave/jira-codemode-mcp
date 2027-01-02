# Architecture and Code Mode

`jira-codemode-mcp` bridges Model Context Protocol clients with the entire Jira Cloud REST surface while keeping context window consumption near ~1,000 tokens.

## Request & Sandbox Flow

```mermaid
flowchart LR
    Client["MCP Client (Claude, Cursor, VS Code, Windsurf, Antigravity)"]
    Transport["Transport (stdio / Streamable HTTP / Workers /mcp)"]
    MCP["@cloudflare/codemode/mcp (search + execute)"]
    Sandbox["Zero-Secret Sandbox (Node --permission VM or DynamicWorkerExecutor)"]
    HostProxy["Host Jira Proxy (Auth, SSRF Origin Lock, Read-Only Guard, 429 Retry)"]
    Jira["Jira Cloud APIs (/rest/api/3, /rest/agile/1.0, /rest/servicedeskapi)"]

    Client <-->|"~1k tokens"| Transport
    Transport --> MCP
    MCP -->|"search / execute"| Sandbox
    Sandbox -->|"codemode.request(opts)"| HostProxy
    HostProxy --> Jira
```

## Progressive Discovery (`search` + `execute`)

Instead of serializing 811 JSON tool schemas into the system prompt (~300,000+ tokens), `openApiMcpServer()` registers two tools:

1. **`search({ code })`**
   Runs an async JavaScript arrow function where `await codemode.spec()` provides the merged OpenAPI 3.0 document with local `#/components/...` `$ref` pointers resolved inline (circular references are marked `{ $circular: "#/components/..." }` so infinite structures like Atlassian Document Format nodes do not crash resolution).
2. **`execute({ code })`**
   Runs an async JavaScript arrow function with both `await codemode.spec()` and `await codemode.request({ method, path, query, body, contentType, rawBody })`. The sandbox holds no credentials; `codemode.request()` crosses IPC or Workers RPC to the trusted host requester.

`@cloudflare/codemode/mcp` caps serialized tool responses at 24,000 characters (~6,000 tokens) using structural truncation, encouraging scripts to filter and project fields inside the sandbox.

### Progressive Companion Skills (`jira-cloud` & `atlassian-adf`)

Atlassian's Platform v3 OpenAPI 3.0 spec omits JSON Schemas for rich-text ADF payloads:

- `Comment.body` and `Worklog.comment` contain only prose descriptions pointing to Atlassian's ADF documentation, with no schema properties.
- `IssueUpdateDetails.fields` and `IssueBean.fields` are open `{ type: "object", additionalProperties: {} }` containers, so `description`, `environment`, and rich-text custom fields carry no structural rules inside `await codemode.spec()`.

Embedding full multi-API workflow playbooks and the Draft-04 `@atlaskit/adf-schema` (`full` stage, 84 definitions) directly into `search`/`execute` tool definitions or the compacted spec would add massive upfront schema weight and weaken the ~1.4k–1.5k token Code Mode footprint. Instead, two companion skills in [`jatkeshave/skills`](https://github.com/jatkeshave/skills) apply **progressive disclosure**:

- [`jira-cloud`](https://github.com/jatkeshave/skills/tree/main/skills/jira-cloud): Loaded for multi-API Platform v3, Software Agile, and JSM workflows (split `createmeta` discovery, transition screen pre-checks, JQL token pagination, Agile sprints, JSM request/queue flows, and multipart uploads).
- [`atlassian-adf`](Atlassian-Document-Format-Skill): Loaded when authoring or validating ADF `version: 1` payloads, checking Platform v3 vs. JSM plain-string comment rules, or running `node <skill-dir>/scripts/adf-cli.mjs`.

```bash
npx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf
pnx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf
```

## Multi-Spec OAS3 Compaction & Namespacing

`scripts/sync-spec.ts` downloads Atlassian's three official OpenAPI 3.0 specifications, compacts them via `compactAndNamespaceSpec`, and writes them to `specs/` (bundled into `dist/specs/` during `vite build`):

| Spec ID    | Endpoints | Paths | Schemas | Compacted Size | Schema Prefix | Tag Prefix   |
| ---------- | --------- | ----- | ------- | -------------- | ------------- | ------------ |
| `platform` | 629       | 433   | 1,048   | ~2.13 MB       | _(none)_      | `[Platform]` |
| `agile`    | 105       | 78    | 66      | ~616 KB        | `Agile_`      | `[Agile]`    |
| `jsm`      | 75        | 50    | 117     | ~320 KB        | `Jsm_`        | `[JSM]`      |

### Why Namespacing Matters

Platform v3, Agile, and Service Management all define component schemas with identical names such as `IssueBean`, `ErrorCollection`, `UserBean`, and `PageBean`. `compactAndNamespaceSpec` rewrites all `components.*` keys and internal `#/components/<section>/<Name>` `$ref` targets in Agile (`Agile_*`) and JSM (`Jsm_*`) before `mergeJiraSpecs` combines them, preventing silent schema collisions.

It also strips `x-atlassian-*`, `x-experimental`, and `webhooks` metadata and truncates prose descriptions over 400 characters at word boundaries while keeping `$ref` strings unexpanded until runtime.

## Build & Workspace Stack

- **Bundler**: **Vite 8** (`build.lib` + `build.rolldownOptions` + `vite-plugin-dts`) emitting `dist/index.js`, `dist/cli.js`, `dist/sandbox-runner.js`, `.d.ts` declarations, and `dist/specs/*.json`.
- **Package Manager**: **`pnpm` v12** configured in `pnpm-workspace.yaml` using camelCase keys and `catalog:` version pinning.
- **Runtime Dependencies**: Only `@cloudflare/codemode`, `@modelcontextprotocol/sdk`, and `zod` — zero native C++ addons or postinstall build scripts, so `npx` and `pnx` execute cleanly without prompts.
