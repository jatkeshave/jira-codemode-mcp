# Code Mode Recipes

Every `search` and `execute` call takes a single `code` string containing an **async JavaScript arrow function** (`async () => { ... }`). Do not use TypeScript syntax inside `code`.

> **Companion Skills:** Install both progressive-disclosure skills from [`jatkeshave/skills`](https://github.com/jatkeshave/skills) — `jira-cloud` for Platform/Agile/JSM multi-API workflows and `atlassian-adf` for ADF v1 schema validation and `adf-cli.mjs`:
>
> ```bash
> npx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf
> pnx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf
> ```

---

## 1. Discovering Endpoints with `search`

### Find Operations by Product Tag or Path

Each merged spec prefixes operation tags with `[Platform]`, `[Agile]`, or `[JSM]`:

```javascript
async () => {
  const spec = await codemode.spec();
  const matches = [];
  for (const [path, pathItem] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(pathItem)) {
      if (!op || typeof op !== "object" || !("operationId" in op)) continue;
      if (path.includes("sprint") || op.tags?.some((t) => t.startsWith("[Agile]"))) {
        matches.push({
          method: method.toUpperCase(),
          path,
          operationId: op.operationId,
          summary: op.summary,
        });
      }
    }
  }
  return matches.slice(0, 25);
};
```

### Inspect Request Body & Response Schema for an Operation

```javascript
async () => {
  const spec = await codemode.spec();
  const op = spec.paths["/rest/api/3/search/jql"]?.post;
  return {
    summary: op?.summary,
    requestBody: op?.requestBody,
    response200: op?.responses?.["200"],
  };
};
```

---

## 2. Searching Issues with `POST /rest/api/3/search/jql`

Jira Cloud v3 removed legacy `GET /rest/api/3/search` offset pagination. Always use **`POST /rest/api/3/search/jql`** with explicit `fields` projection (to avoid 200+ custom fields) and `nextPageToken`:

```javascript
async () => {
  const page = await codemode.request({
    method: "POST",
    path: "/rest/api/3/search/jql",
    body: {
      jql: "project = PROJ AND statusCategory != Done ORDER BY updated DESC",
      fields: ["summary", "status", "assignee", "priority", "updated"],
      maxResults: 25,
    },
  });

  return {
    nextPageToken: page.nextPageToken ?? null,
    issues: (page.issues ?? []).map((issue) => ({
      key: issue.key,
      summary: issue.fields?.summary,
      status: issue.fields?.status?.name,
      assignee: issue.fields?.assignee?.displayName ?? "Unassigned",
    })),
  };
};
```

Note: `POST /rest/api/3/search/jql` is allowlisted even when `--read-only` / `JIRA_READ_ONLY=true` is enabled.

---

## 3. Chaining Agile Boards -> Active Sprint -> Issues

Execute multi-step workflows in a single round-trip:

```javascript
async () => {
  const boards = await codemode.request({
    method: "GET",
    path: "/rest/agile/1.0/board",
    query: { type: "scrum", maxResults: 10 },
  });

  const board = boards.values?.[0];
  if (!board) return { error: "No scrum boards found" };

  const sprints = await codemode.request({
    method: "GET",
    path: `/rest/agile/1.0/board/${board.id}/sprint`,
    query: { state: "active" },
  });

  const activeSprint = sprints.values?.[0];
  if (!activeSprint) return { board: board.name, activeSprint: null };

  const sprintIssues = await codemode.request({
    method: "GET",
    path: `/rest/agile/1.0/sprint/${activeSprint.id}/issue`,
    query: { fields: "summary,status,assignee", maxResults: 50 },
  });

  return {
    board: board.name,
    sprint: activeSprint.name,
    total: sprintIssues.total,
    issues: (sprintIssues.issues ?? []).map((i) => ({
      key: i.key,
      summary: i.fields?.summary,
      status: i.fields?.status?.name,
    })),
  };
};
```

---

## 4. Creating an Issue or Comment with ADF v1

Jira Cloud Platform v3 requires **Atlassian Document Format (`"version": 1`)** objects for `description` and `comment.body`, whereas Jira Service Management (JSM) comments on `/rest/servicedeskapi/request/{issueIdOrKey}/comment` require a **plain string** (`body: string`). See [Atlassian Document Format Skill](Atlassian-Document-Format-Skill) for node/mark rules, pre-flight validation with `adf-cli.mjs`, and common `400 INVALID_INPUT` traps.

### Platform v3 Multi-Block Issue Description + Comment (ADF v1)

```javascript
async () => {
  const description = {
    type: "doc",
    version: 1,
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Webhook Delivery Timeout" }],
      },
      {
        type: "panel",
        attrs: { panelType: "warning" },
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Impact: ", marks: [{ type: "strong" }] },
              {
                type: "text",
                text: "Intermittent 504 responses on outbound queue workers.",
              },
            ],
          },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "Inspect retry queue " },
                  { type: "text", text: "webhook.events", marks: [{ type: "code" }] },
                ],
              },
            ],
          },
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Verify backoff ceiling does not exceed 30s" }],
              },
            ],
          },
        ],
      },
      {
        type: "codeBlock",
        attrs: { language: "json" },
        content: [
          {
            type: "text",
            text: '{\n  "maxRetries": 3,\n  "timeoutMs": 5000\n}',
          },
        ],
      },
    ],
  };

  const created = await codemode.request({
    method: "POST",
    path: "/rest/api/3/issue",
    body: {
      fields: {
        project: { key: "PROJ" },
        issuetype: { name: "Task" },
        summary: "Investigate intermittent webhook timeout",
        description,
      },
    },
  });

  await codemode.request({
    method: "POST",
    path: `/rest/api/3/issue/${created.key}/comment`,
    body: {
      body: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Initial diagnostics attached; monitoring next retry window.",
              },
            ],
          },
        ],
      },
    },
  });

  return { key: created.key, id: created.id };
};
```

### Platform v3 ADF vs. JSM Plain-String Comments

Do **not** send an ADF `{ type: "doc", version: 1, ... }` object to JSM customer request comments:

```javascript
async () => {
  // JSM requires a plain string `body`, NOT an ADF JSON document
  return await codemode.request({
    method: "POST",
    path: "/rest/servicedeskapi/request/SD-42/comment",
    body: {
      body: "Investigating webhook timeouts; updates will follow shortly.",
      public: true,
    },
  });
};
```

> **Tip:** When updating an existing issue `description` via `PUT /rest/api/3/issue/{issueIdOrKey}`, read the current `description` with `GET /rest/api/3/issue/{issueIdOrKey}?fields=description` first and append to `description.content` so existing blocks are preserved.

---

## 5. Issue Create & Transition Lifecycle (Split `createmeta` -> Create -> Transition)

Monolithic `GET /rest/api/3/issue/createmeta` was removed (`CHANGE-1304`) and is blocked before network I/O. Discover issue types and required create fields using the split endpoints, create the issue, inspect allowed transitions with `?expand=transitions.fields`, and then transition in a single `execute` script:

```javascript
async () => {
  const projectKey = "PROJ";

  // 1. Discover issue types for the project (split createmeta step 1)
  const metaTypes = await codemode.request({
    method: "GET",
    path: `/rest/api/3/issue/createmeta/${projectKey}/issuetypes`,
  });
  const issueType = (metaTypes.issueTypes ?? metaTypes.values ?? []).find((t) => t.name === "Task");
  if (!issueType) return { error: `Task issue type not found in ${projectKey}` };

  // 2. Inspect required create fields for the issue type (split createmeta step 2)
  const metaFields = await codemode.request({
    method: "GET",
    path: `/rest/api/3/issue/createmeta/${projectKey}/issuetypes/${issueType.id}`,
  });
  const requiredFields = (metaFields.fields ?? metaFields.values ?? [])
    .filter((f) => f.required === true)
    .map((f) => f.fieldId ?? f.key);

  // 3. Create the issue with ADF v1 description
  const created = await codemode.request({
    method: "POST",
    path: "/rest/api/3/issue",
    body: {
      fields: {
        project: { key: projectKey },
        issuetype: { id: issueType.id },
        summary: "Audit webhook retry backoff",
        description: {
          type: "doc",
          version: 1,
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Verify exponential backoff ceiling is 30s." }],
            },
          ],
        },
      },
    },
  });

  // 4. Inspect available transitions and any required transition screen fields
  const transitionsResp = await codemode.request({
    method: "GET",
    path: `/rest/api/3/issue/${created.key}/transitions`,
    query: { expand: "transitions.fields" },
  });
  const targetTransition = (transitionsResp.transitions ?? []).find(
    (t) => t.name === "In Progress",
  );
  if (!targetTransition) {
    return { key: created.key, requiredFields, transitioned: false };
  }

  // 5. Execute the transition (include any required screen fields from step 4)
  await codemode.request({
    method: "POST",
    path: `/rest/api/3/issue/${created.key}/transitions`,
    body: { transition: { id: targetTransition.id } },
  });

  return {
    key: created.key,
    requiredFields,
    transitionedTo: targetTransition.name,
  };
};
```

---

## 6. Querying Jira Service Management (JSM) Queues

`createJiraRequester` automatically injects `X-ExperimentalApi: opt-in` on `/rest/servicedeskapi/` requests and `X-Atlassian-Token: no-check` on Platform v3 and JSM multipart upload `POST` endpoints (attachments, avatars, and `attachTemporaryFile`):

```javascript
async () => {
  const desks = await codemode.request({
    method: "GET",
    path: "/rest/servicedeskapi/servicedesk",
    query: { limit: 10 },
  });

  const desk = desks.values?.[0];
  if (!desk) return { serviceDesks: [] };

  const queues = await codemode.request({
    method: "GET",
    path: `/rest/servicedeskapi/servicedesk/${desk.id}/queue`,
    query: { includeCount: true, limit: 20 },
  });

  return {
    serviceDesk: desk.projectName,
    queues: (queues.values ?? []).map((q) => ({
      id: q.id,
      name: q.name,
      issueCount: q.issueCount,
    })),
  };
};
```
