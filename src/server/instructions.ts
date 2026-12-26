/**
 * Concise Code Mode instructions embedded in the MCP `execute` tool description.
 */
export const JIRA_CODEMODE_INSTRUCTIONS = [
  "Jira Cloud REST API Guidelines:",
  "- Namespaces: Platform v3 (`/rest/api/3/...`, tag `[Platform]`), Agile (`/rest/agile/1.0/...`, tag `[Agile]`), and Jira Service Management (`/rest/servicedeskapi/...`, tag `[JSM]`; `X-ExperimentalApi: opt-in` is added automatically).",
  '- JQL Search: Always use `POST /rest/api/3/search/jql` with `{ jql, fields: ["summary", "status", ...], maxResults, nextPageToken }`. Do not use removed `GET`/`POST /rest/api/3/search`. Always project `fields` to avoid customfield bloat.',
  "- Expressions: Use `POST /rest/api/3/expression/evaluate` (not removed `/rest/api/3/expression/eval`). Prefer non-deprecated endpoints when `op.deprecated === true` in `codemode.spec()`.",
  '- Rich Text (ADF v1): Platform v3 `description` and `comment.body` require Atlassian Document Format: `{ type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "..." }] }] }`.',
  "- Safety & Size: Pass relative `/rest/...` paths only, chain multi-step calls in one `execute` script, and project/summarize returned fields to stay within response budgets.",
].join("\n");
