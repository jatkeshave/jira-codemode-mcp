/**
 * Concise Code Mode instructions embedded in the MCP `execute` tool description.
 */
export const JIRA_CODEMODE_INSTRUCTIONS = [
  "Jira Cloud REST API Guidelines:",
  "- Namespaces: Platform v3 (`/rest/api/3/...`, `[Platform]`), Agile (`/rest/agile/1.0/...`, `[Agile]`), JSM (`/rest/servicedeskapi/...`, `[JSM]`; `X-ExperimentalApi: opt-in` and upload `X-Atlassian-Token: no-check` are auto-injected).",
  '- JQL & Expressions: Use `POST /rest/api/3/search/jql` with `{ jql, fields: ["summary", "status", ...], maxResults, nextPageToken }` (never removed `/rest/api/3/search`; always project `fields`). Use `POST /rest/api/3/expression/evaluate` (not `/expression/eval`).',
  '- Rich Text: Platform v3 `description` and `comment.body` require ADF v1 (`{ type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "..." }] }] }`). JSM `POST /rest/servicedeskapi/request/{issueIdOrKey}/comment` requires a plain-string `body` (`public: true | false`), never an ADF object.',
  "- Lifecycle Pre-Checks: Discover required create fields via `GET /rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes` -> `.../{issueTypeId}` (never monolithic `/rest/api/3/issue/createmeta`); query `GET /rest/api/3/issue/{key}/transitions?expand=transitions.fields` before `POST .../transitions`; read existing rich-text fields with `GET` before `PUT`.",
  "- Companion Skills: Load `jira-cloud` for multi-step Platform/Agile/JSM workflows and `atlassian-adf` when authoring or validating ADF v1 payloads.",
  "- Safety & Size: Pass relative `/rest/...` paths only, avoid `op.deprecated === true` operations, chain calls in one `execute` script, and summarize returned fields.",
].join("\n");
