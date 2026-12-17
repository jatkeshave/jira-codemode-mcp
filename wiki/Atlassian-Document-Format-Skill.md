# Atlassian Document Format Skill (`jira-codemode-adf`)

[`jira-codemode-adf`](https://github.com/jatkeshave/jira-codemode-mcp/blob/main/skills/jira-codemode-adf/SKILL.md) is the companion Agent Skill for `jira-codemode-mcp`. It supplies Atlassian Document Format (ADF `version: 1`) schemas, endpoint distinctions, and a standalone validator/exporter CLI on demand—eliminating `400 INVALID_INPUT` trial-and-error while keeping the MCP server's upfront tool context at **~1,000 tokens**.

---

## Why Atlassian OAS3 Omits ADF Schemas

When an agent inspects Jira endpoints via `await codemode.spec()`, Platform v3 request schemas leave rich-text payloads untyped:

- **`Comment.body` & `Worklog.comment`**: Declared in `specs/jira-platform-v3.min.json` with only a prose `description` linking to Atlassian's ADF documentation—zero `type`, `properties`, or node rules.
- **`IssueUpdateDetails.fields` & `IssueBean.fields`**: Declared as open `{ "type": "object", "additionalProperties": {} }` maps, so `description`, `environment`, and rich-text `customfield_*` fields expose no structural constraints in OAS3.

Because OAS3 exposes no ADF grammar, models guessing ADF structures frequently violate Jira's strict server-side validator (empty `text` nodes, illegal `code` mark combinations, invalid `date` timestamps, or Confluence-only nodes).

---

## Progressive Disclosure vs. MCP Context

Embedding the full Draft-04 `@atlaskit/adf-schema` (`full` stage, 84 definitions) inside MCP tool definitions or `specs/jira-platform-v3.min.json` would bloat the baseline context window on every Jira session, even for read-only JQL searches and Agile board queries.

`jira-codemode-adf` keeps the MCP boundary lean:

1. **`jira-codemode-mcp` (MCP Server)**: Always ~1,000 tokens (`search` + `execute`).
2. **`skills/jira-codemode-adf/SKILL.md` (Trigger & Core Contract)**: Loaded only when a task reads, writes, or converts Jira rich text.
3. **`skills/jira-codemode-adf/references/*.md` (Deep Reference)**: Loaded only when constructing complex blocks, inline nodes, marks, or bulk ADF payloads.
4. **`skills/jira-codemode-adf/scripts/adf-cli.mjs` (Pre-Flight CLI)**: Validates payloads locally before calling `execute`.

---

## Installation & Discovery

### Install with `npx` or `pnx` (`pnpm` v12)

```bash
# Install skills from this repository into the current project
npx skills add jatkeshave/jira-codemode-mcp
pnx skills add jatkeshave/jira-codemode-mcp

# Target only jira-codemode-adf, or install globally (-g) across workspaces
npx skills add jatkeshave/jira-codemode-mcp@jira-codemode-adf
npx skills add jatkeshave/jira-codemode-mcp -g
pnx skills add jatkeshave/jira-codemode-mcp@jira-codemode-adf -g
```

### Workspace Discovery & Manual Client Install

- **Repository discovery manifest**: `.agents/skills.json` contains `{"entries":[{"path":"skills"}]}`, so agents running inside a clone of `jira-codemode-mcp` discover `skills/jira-codemode-adf/SKILL.md` automatically.
- **Manual client setup**: For agents without the `skills` CLI, copy `skills/jira-codemode-adf/` into your project or user skills directory (for example `.agents/skills/jira-codemode-adf`, `.claude/skills/jira-codemode-adf`, `~/.agents/skills/jira-codemode-adf`, or `~/.gemini/antigravity/skills/jira-codemode-adf`).

---

## Format Version & Schema Sync Pipeline

| Artifact / Command                      | Purpose                                      | Details                                                                                                                                                                            |
| --------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADF root payload                        | Required document envelope                   | `{"version": 1, "type": "doc", "content": [...]}`                                                                                                                                  |
| Official JSON Schema                    | Draft-04 schema (`full` stable stage)        | `@atlaskit/adf-schema` (`http://go.atlassian.com/adf-json-schema`)                                                                                                                 |
| Vendored schema & metadata              | Minified schema + integrity tracking         | `scripts/adf/schema/adf-v1-full.min.json`, `scripts/adf/schema/manifest.json`, and `skills/jira-codemode-adf/GENERATION.md`                                                        |
| `pnpm run build:skill`                  | Bundle standalone CLI via Vite 8             | Builds `scripts/adf/adf-cli.ts` (`vite.skill.config.ts`) into `skills/jira-codemode-adf/scripts/adf-cli.mjs`                                                                       |
| `pnpm run sync:adf`                     | Sync latest `@atlaskit/adf-schema` & rebuild | Verifies npm tarball `sha512` integrity, extracts `json-schema/v1/full.json`, updates metadata, and runs `build:skill` (`pnpm run sync:adf -- --force` forces rewrite)             |
| `.github/workflows/sync-adf-schema.yml` | Weekly automated schema sync                 | Runs Mondays at `07:00 UTC` (plus `workflow_dispatch`); content-hash gated on `sha256` so patch bumps without schema changes open zero PRs (leaves `sync-jira-spec.yml` untouched) |

---

## Standalone CLI (`adf-cli.mjs`)

`skills/jira-codemode-adf/scripts/adf-cli.mjs` is a self-contained Vite 8 bundle with zero `node_modules` dependencies at runtime. Invoke it with `node` from any directory:

```bash
# Validate an ADF JSON file (or pipe JSON via stdin; validate is the default subcommand)
node <skill-dir>/scripts/adf-cli.mjs validate payload.json
node <skill-dir>/scripts/adf-cli.mjs validate payload.json --json
cat payload.json | node <skill-dir>/scripts/adf-cli.mjs --json

# Export ADF JSON (file or stdin) to plain text, Markdown, or XSS-safe HTML
node <skill-dir>/scripts/adf-cli.mjs export description.json --format text
node <skill-dir>/scripts/adf-cli.mjs export description.json --format markdown
cat description.json | node <skill-dir>/scripts/adf-cli.mjs export --format html

# Print usage help
node <skill-dir>/scripts/adf-cli.mjs --help
```

- **`validate [file.json] [--json]`**: Runs Draft-04 validation (`@cfworker/json-schema`) plus AST diagnostics for Jira Cloud REST v3 traps. Exits `0` when valid and `1` on errors.
- **`export [file.json] --format <text|markdown|html>`**: Renders ADF blocks, inline nodes, and marks. HTML output escapes `&`, `<`, `>`, `"`, and `'` and restricts links to `http:`, `https:`, and `mailto:` protocols (neutralizing `javascript:` and `data:` URIs). Exits `0` on valid `{ "type": "doc", ... }` input and `1` on parse or usage errors.

---

## Platform v3 ADF Endpoints vs. JSM Plain-String Comments

Use ADF `version: 1` objects on **Jira Cloud Platform v3** write endpoints, and **never** on Jira Service Management customer request comments:

| Product     | Method & Path                                              | ADF / Body Field                                                      | Payload Format               |
| ----------- | ---------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------- |
| Platform v3 | `POST /rest/api/3/issue`                                   | `fields.description`, `fields.environment`, rich-text `customfield_*` | ADF `doc` (`version: 1`)     |
| Platform v3 | `POST /rest/api/3/issue/bulk`                              | `issueUpdates[].fields.description`, rich-text `customfield_*`        | ADF `doc` (`version: 1`)     |
| Platform v3 | `PUT /rest/api/3/issue/{issueIdOrKey}`                     | `fields.description` / `update.<field>`                               | ADF `doc` (`version: 1`)     |
| Platform v3 | `POST /rest/api/3/issue/{issueIdOrKey}/transitions`        | `fields.*` screen fields & `update.comment[].add.body`                | ADF `doc` (`version: 1`)     |
| Platform v3 | `POST /rest/api/3/issue/{issueIdOrKey}/comment`            | `body`                                                                | ADF `doc` (`version: 1`)     |
| Platform v3 | `PUT /rest/api/3/issue/{issueIdOrKey}/comment/{id}`        | `body`                                                                | ADF `doc` (`version: 1`)     |
| Platform v3 | `POST /rest/api/3/issue/{issueIdOrKey}/worklog`            | `comment`                                                             | ADF `doc` (`version: 1`)     |
| Platform v3 | `PUT /rest/api/3/issue/{issueIdOrKey}/worklog/{id}`        | `comment`                                                             | ADF `doc` (`version: 1`)     |
| Platform v3 | `POST /rest/api/3/issueLink`                               | `comment.body`                                                        | ADF `doc` (`version: 1`)     |
| Platform v3 | `POST /rest/api/3/bulk/issues/fields`                      | `editedFieldsInput.richTextFields[].richText.adfValue`                | ADF `doc` (`version: 1`)     |
| **JSM**     | `POST /rest/servicedeskapi/request/{issueIdOrKey}/comment` | `body` (`public: true \| false`)                                      | **Plain `string` (NOT ADF)** |

> **Note:** `POST /rest/api/3/bulk/issues/move` also accepts ADF on required destination rich-text fields using `MandatoryFieldValueForADF` (`{ "type": "adf", "value": { "version": 1, "type": "doc", "content": [...] } }`).

---

## Top `400 INVALID_INPUT` Traps

1. **Plain string sent to Platform v3 (or ADF sent to JSM)**: Platform v3 rejects string `description`/`comment.body` payloads; `/rest/servicedeskapi/request/{issueIdOrKey}/comment` rejects ADF objects because `Jsm_CommentCreateDTO.body` requires `"type": "string"`.
2. **Wrong or missing envelope**: Root must be `{"version": 1, "type": "doc", "content": [...]}` (`version: 2` or missing `version` fails).
3. **Empty text nodes (`"text": ""`)**: `text` requires `minLength: 1`. Omit empty spacer nodes or use a `paragraph` with valid non-empty content or a `rule` node.
4. **Combining `code` mark with visual marks**: Never combine `code` with `strong`, `em`, `strike`, `underline`, `subsup`, or `textColor` in the same `marks` array—split into adjacent text nodes or keep `code` standalone.
5. **Marks inside `codeBlock`**: `text` nodes inside `codeBlock` must have **zero marks** (no `textColor`, `link`, `strong`, etc.).
6. **Raw `text` inside `listItem`, `tableCell`, or `tableHeader`**: Always wrap inline `text` inside a block node such as `paragraph` (and use `taskList`/`taskItem` for checkboxes).
7. **`expand` inside table cells**: Use `nestedExpand` (never top-level `expand`) inside `tableCell` or `tableHeader`.
8. **Invalid `date.attrs.timestamp`**: Must be a **UTC epoch milliseconds string** (e.g. `"1797724800000"`), not a number and not an ISO-8601 date string.
9. **Invalid `status.attrs.color`**: Only `neutral`, `purple`, `blue`, `red`, `yellow`, and `green` are allowed (e.g. `"orange"` fails).
10. **Unresolved `@mention` `accountId` or destructive `PUT` overwrites**: Look up real `accountId` values via `GET /rest/api/3/user/search?query=...` instead of guessing from emails, and read existing `description` via `GET` before calling `PUT /rest/api/3/issue/{issueIdOrKey}` so prior blocks are not wiped. Avoid Confluence/`stage-0` nodes (`layoutSection`, `bodiedExtension`, `multiBodiedExtension`, `syncBlock`, `bodiedSyncBlock`) in Jira REST requests.
