# Code Mode Recipes

Every `search` and `execute` call takes a single `code` string containing an **async JavaScript arrow function** (`async () => { ... }`). Do not use TypeScript syntax inside `code`.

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

Jira Cloud Platform v3 requires **Atlassian Document Format (ADF v1)** for `description` and `comment.body`:

```javascript
async () => {
  const created = await codemode.request({
    method: "POST",
    path: "/rest/api/3/issue",
    body: {
      fields: {
        project: { key: "PROJ" },
        issuetype: { name: "Task" },
        summary: "Investigate intermittent webhook timeout",
        description: {
          type: "doc",
          version: 1,
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "Review retry logs and verify queue backoff thresholds.",
                },
              ],
            },
          ],
        },
      },
    },
  });

  return { key: created.key, id: created.id };
};
```

---

## 5. Querying Jira Service Management (JSM) Queues

`createJiraRequester` automatically injects `X-ExperimentalApi: opt-in` on `/rest/servicedeskapi/` requests:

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
