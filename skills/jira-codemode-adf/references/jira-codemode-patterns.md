# Jira Code Mode ADF Patterns

## Contents

- [Platform v3 vs JSM Endpoint Matrix](#platform-v3-vs-jsm-endpoint-matrix)
- [CLI Validation and Export](#cli-validation-and-export)
- [Incident Creation and Mention Lookup](#incident-creation-and-mention-lookup)
- [Read-Modify-Write Without Data Loss](#read-modify-write-without-data-loss)
- [JSM Plain-String Comments](#jsm-plain-string-comments)
- [Bulk Move MandatoryFieldValueForADF and Bulk Edit](#bulk-move-mandatoryfieldvalueforadf-and-bulk-edit)

## Platform v3 vs JSM Endpoint Matrix

Platform v3 rich-text fields accept ADF v1 JSON. JSM request comments require a plain string.

| Endpoint            | Method & Path                                              | ADF Location                                                        |
| ------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------- |
| Create issue        | `POST /rest/api/3/issue`                                   | `fields.description`, `fields.environment`, custom rich-text fields |
| Bulk create issues  | `POST /rest/api/3/issue/bulk`                              | `issueUpdates[].fields.description`, `environment`                  |
| Edit issue          | `PUT /rest/api/3/issue/{issueIdOrKey}`                     | `fields` or `update` for rich-text fields                           |
| Transition issue    | `POST /rest/api/3/issue/{issueIdOrKey}/transitions`        | `fields.description`, `update.comment[].add.body`                   |
| Add comment         | `POST /rest/api/3/issue/{issueIdOrKey}/comment`            | `body`                                                              |
| Update comment      | `PUT /rest/api/3/issue/{issueIdOrKey}/comment/{id}`        | `body`                                                              |
| Add worklog         | `POST /rest/api/3/issue/{issueIdOrKey}/worklog`            | `comment`                                                           |
| Update worklog      | `PUT /rest/api/3/issue/{issueIdOrKey}/worklog/{id}`        | `comment`                                                           |
| Link issues         | `POST /rest/api/3/issueLink`                               | `comment.body`                                                      |
| Bulk move issues    | `POST /rest/api/3/bulk/issues/move`                        | `targetMandatoryFields.fields.<key>` (`MandatoryFieldValueForADF`)  |
| Bulk edit fields    | `POST /rest/api/3/bulk/issues/fields`                      | `editedFieldsInput.richTextFields[].richText.adfValue`              |
| JSM request comment | `POST /rest/servicedeskapi/request/{issueIdOrKey}/comment` | Plain `string` in `body` (never ADF)                                |

## CLI Validation and Export

Jira OpenAPI specs omit internal ADF schemas, so `codemode.spec()` cannot validate ADF payloads.

Run [adf-cli.mjs](../scripts/adf-cli.mjs) with Node.js before sending any generated or edited ADF payload.

```bash
# Validate a file (JSON report or human-readable stderr)
node <skill-dir>/scripts/adf-cli.mjs validate payload.json --json

# Default subcommand is validate and reads stdin when file is omitted
cat payload.json | node <skill-dir>/scripts/adf-cli.mjs --json

# Export ADF JSON to text, Markdown, or HTML
node <skill-dir>/scripts/adf-cli.mjs export fetched-description.json --format text
node <skill-dir>/scripts/adf-cli.mjs export fetched-description.json --format markdown
node <skill-dir>/scripts/adf-cli.mjs export fetched-description.json --format html
```

Never hand-write an ADF-to-Markdown converter. Run `node <skill-dir>/scripts/adf-cli.mjs export --format markdown` instead.

## Incident Creation and Mention Lookup

Always fetch a user `accountId` via `/rest/api/3/user/search` before building a `mention` node.

Fall back to plain `text` if privacy rules hide the user record.

```javascript
async () => {
  const email = "alice@example.com";
  const users = await codemode.request({
    method: "GET",
    path: "/rest/api/3/user/search",
    query: { query: email },
  });
  const alice = Array.isArray(users) ? users.find((u) => u?.accountId) : null;
  const ownerNode = alice
    ? { type: "mention", attrs: { id: alice.accountId, text: `@${alice.displayName || "Alice"}` } }
    : { type: "text", text: `Alice (${email})` };

  const description = {
    version: 1,
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Endpoint: " },
          { type: "text", text: "POST /v1/charge", marks: [{ type: "code" }] },
          { type: "text", text: " Status: " },
          { type: "status", attrs: { text: "DEGRADED", color: "yellow" } },
          { type: "text", text: " Owner: " },
          ownerNode,
          { type: "text", text: " Due: " },
          { type: "date", attrs: { timestamp: String(Date.UTC(2026, 11, 20)) } },
        ],
      },
      { type: "paragraph", content: [] },
      {
        type: "codeBlock",
        attrs: { language: "typescript" },
        content: [{ type: "text", text: "const retryCount = 3;" }],
      },
    ],
  };

  return codemode.request({
    method: "POST",
    path: "/rest/api/3/issue",
    body: {
      fields: {
        project: { key: "INC" },
        issuetype: { name: "Incident" },
        summary: "Gateway retry degradation",
        description,
      },
    },
  });
};
```

## Read-Modify-Write Without Data Loss

`PUT /rest/api/3/issue/{issueIdOrKey}` overwrites the entire `description` field.

Chain `GET` and `PUT` in one `execute` script to append blocks without losing existing content.

```javascript
async () => {
  const issue = await codemode.request({
    method: "GET",
    path: "/rest/api/3/issue/INC-108",
    query: { fields: "description" },
  });

  const existing = issue?.fields?.description;
  let baseContent = [];
  if (existing && typeof existing === "object" && existing.type === "doc") {
    if (existing.version !== 1 || !Array.isArray(existing.content)) {
      throw new Error("Unsupported existing description format");
    }
    baseContent = existing.content;
  } else if (typeof existing === "string" && existing.length > 0) {
    baseContent = [{ type: "paragraph", content: [{ type: "text", text: existing }] }];
  }

  const nextDescription = {
    version: 1,
    type: "doc",
    content: [
      ...baseContent,
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Postmortem Root Cause" }],
      },
      {
        type: "paragraph",
        content: [{ type: "text", text: "Timeout threshold updated across EU gateway workers." }],
      },
    ],
  };

  await codemode.request({
    method: "PUT",
    path: "/rest/api/3/issue/INC-108",
    body: { fields: { description: nextDescription } },
  });

  return { updatedBlocks: nextDescription.content.length };
};
```

The same pattern applies to `PUT /rest/api/3/issue/{issueIdOrKey}/comment/{id}` when updating an existing comment.

## JSM Plain-String Comments

Never send an ADF JSON object to `/rest/servicedeskapi/request/{issueIdOrKey}/comment`.

That endpoint expects `Jsm_CommentCreateDTO` with a plain string `body` and a boolean `public` flag.

```javascript
async () => {
  return codemode.request({
    method: "POST",
    path: "/rest/servicedeskapi/request/SD-42/comment",
    body: {
      body: "Service is restored and monitoring is active.",
      public: true,
    },
  });
};
```

## Bulk Move MandatoryFieldValueForADF and Bulk Edit

`POST /rest/api/3/bulk/issues/move` wraps mandatory rich-text fields inside `MandatoryFieldValueForADF`.

Set `type` to `"adf"` and put the ADF `doc` inside `value`.

```json
{
  "targetToSourcesMapping": {
    "OPS,10001,": {
      "issueIdsOrKeys": ["INC-108"],
      "inferClassificationDefaults": true,
      "inferFieldDefaults": false,
      "inferStatusDefaults": true,
      "inferSubtaskTypeDefault": true,
      "targetMandatoryFields": [
        {
          "fields": {
            "description": {
              "type": "adf",
              "retain": true,
              "value": {
                "version": 1,
                "type": "doc",
                "content": [
                  {
                    "type": "paragraph",
                    "content": [{ "type": "text", "text": "Migrated incident description." }]
                  }
                ]
              }
            }
          }
        }
      ]
    }
  }
}
```

For bulk updates via `POST /rest/api/3/bulk/issues/fields`, pass `editedFieldsInput.richTextFields` items:

```json
{
  "selectedActions": ["description"],
  "selectedIssueIdsOrKeys": ["INC-108"],
  "editedFieldsInput": {
    "richTextFields": [
      {
        "fieldId": "description",
        "richText": {
          "adfValue": {
            "version": 1,
            "type": "doc",
            "content": [
              {
                "type": "paragraph",
                "content": [{ "type": "text", "text": "Updated via JiraRichTextField." }]
              }
            ]
          }
        }
      }
    ]
  }
}
```
