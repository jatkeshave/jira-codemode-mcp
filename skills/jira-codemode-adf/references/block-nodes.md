# ADF v1 Block Nodes

## Contents

- [Document Root](#document-root)
- [Top-Level Block Nodes (16)](#top-level-block-nodes-16)
- [Child Block Nodes (9)](#child-block-nodes-9)
- [Confluence and Stage-0 Blocks](#confluence-and-stage-0-blocks)
- [Valid Multi-Block Document](#valid-multi-block-document)

## Document Root

Every ADF v1 payload starts with `{ "version": 1, "type": "doc", "content": [...] }`.

Place only valid top-level block nodes inside `doc.content`.

## Top-Level Block Nodes (16)

| Type           | Required Fields                      | Allowed Children                                    | Key Rules                                                                                        |
| -------------- | ------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `paragraph`    | `type`                               | Inline nodes                                        | Omit `text` nodes for blank lines. Use `content: []`.                                            |
| `heading`      | `type`, `attrs.level`                | Inline nodes                                        | `level` accepts `1` through `6`.                                                                 |
| `bulletList`   | `type`, `content`                    | `listItem`                                          | Needs at least one `listItem`.                                                                   |
| `orderedList`  | `type`, `content`                    | `listItem`                                          | Optional `attrs.order` starts at `0` or higher.                                                  |
| `taskList`     | `type`, `attrs.localId`, `content`   | `taskItem`, `taskList`, `blockTaskItem`             | Needs non-empty `localId` and one child.                                                         |
| `decisionList` | `type`, `attrs.localId`, `content`   | `decisionItem`                                      | Needs `localId` and at least one item.                                                           |
| `blockquote`   | `type`, `content`                    | `paragraph`, lists, `codeBlock`, media, `extension` | Needs at least one child block.                                                                  |
| `codeBlock`    | `type`                               | Unmarked `text` only                                | Never place marks on child `text` or `codeBlock`.                                                |
| `panel`        | `type`, `attrs.panelType`, `content` | Block nodes                                         | `panelType`: `info`, `note`, `tip`, `warning`, `error`, `success`, `custom`.                     |
| `rule`         | `type`                               | None                                                | Horizontal divider with no `content`.                                                            |
| `table`        | `type`, `content`                    | `tableRow`                                          | Needs at least one `tableRow`.                                                                   |
| `expand`       | `type`, `content`                    | Block nodes and `nestedExpand`                      | Allowed at root or panels. Forbidden inside `tableCell`.                                         |
| `mediaSingle`  | `type`, `attrs.layout`, `content`    | `media` and optional `caption`                      | `layout`: `wide`, `full-width`, `center`, `wrap-right`, `wrap-left`, `align-end`, `align-start`. |
| `mediaGroup`   | `type`, `content`                    | `media`                                             | Holds one or more file or link `media` items.                                                    |
| `blockCard`    | `type`, `attrs`                      | None                                                | Requires `url`, `data`, or `datasource` inside `attrs`.                                          |
| `embedCard`    | `type`, `attrs.url`, `attrs.layout`  | None                                                | Optional `width` (`0` to `100`), `originalWidth`, `originalHeight`.                              |

## Child Block Nodes (9)

Never place inline nodes directly inside block containers. Wrap text in `paragraph` inside containers.

| Type           | Parent Node                          | Required Fields                        | Allowed Children & Rules                                        |
| -------------- | ------------------------------------ | -------------------------------------- | --------------------------------------------------------------- |
| `listItem`     | `bulletList`, `orderedList`          | `type`, `content`                      | Holds `paragraph`, nested lists, `codeBlock`, or `mediaSingle`. |
| `taskItem`     | `taskList`                           | `type`, `attrs.localId`, `attrs.state` | `attrs.state` is `TODO` or `DONE`. Holds inline nodes directly. |
| `decisionItem` | `decisionList`                       | `type`, `attrs.localId`, `attrs.state` | Holds inline nodes directly.                                    |
| `tableRow`     | `table`                              | `type`, `content`                      | Holds `tableHeader` or `tableCell` nodes.                       |
| `tableHeader`  | `tableRow`                           | `type`, `content`                      | Holds block nodes or `nestedExpand`. Never raw `text`.          |
| `tableCell`    | `tableRow`                           | `type`, `content`                      | Holds block nodes or `nestedExpand`. Never `expand`.            |
| `nestedExpand` | `tableCell`, `tableHeader`, `expand` | `type`, `attrs`, `content`             | Needs `attrs.title` (or empty `attrs`) and non-nestable blocks. |
| `media`        | `mediaSingle`, `mediaGroup`          | `type`, `attrs`                        | Use `file`/`link` (`id`, `collection`) or `external` (`url`).   |
| `caption`      | `mediaSingle`                        | `type`                                 | Optional second child after `media`. Holds inline nodes.        |

Schema note: `taskList` also supports `blockTaskItem` (`attrs.localId`, `attrs.state`, and `paragraph` or `extension` children).

## Confluence and Stage-0 Blocks

The full JSON schema includes Confluence and stage-0 nodes that Jira Cloud REST v3 may reject.

- `layoutSection` (`layoutColumn` children with `attrs.width` from `0` to `100`): Confluence multi-column layout.
- `extension` and `bodiedExtension`: Atlassian Connect or Forge macro blocks.
- `multiBodiedExtension`: multi-tab macro block outside Jira standard fields.
- `syncBlock` and `bodiedSyncBlock`: synchronized content blocks carrying `resourceId` and `localId`.

Use standard Jira blocks (`paragraph`, `panel`, `table`, `expand`) for Jira issue descriptions and comments.

## Valid Multi-Block Document

The document below uses headings, blank spacer paragraphs, nested lists, task lists, tables with `nestedExpand`, panels, and `codeBlock`.

```json
{
  "version": 1,
  "type": "doc",
  "content": [
    {
      "type": "heading",
      "attrs": { "level": 2 },
      "content": [{ "type": "text", "text": "Outage Summary" }]
    },
    {
      "type": "panel",
      "attrs": { "panelType": "warning" },
      "content": [
        {
          "type": "paragraph",
          "content": [{ "type": "text", "text": "Gateway retries failed across EU pods." }]
        }
      ]
    },
    {
      "type": "paragraph",
      "content": []
    },
    {
      "type": "blockquote",
      "content": [
        {
          "type": "paragraph",
          "content": [{ "type": "text", "text": "Escalated by on-call SRE." }]
        }
      ]
    },
    {
      "type": "rule"
    },
    {
      "type": "bulletList",
      "content": [
        {
          "type": "listItem",
          "content": [
            {
              "type": "paragraph",
              "content": [{ "type": "text", "text": "Check gateway nodes" }]
            },
            {
              "type": "bulletList",
              "content": [
                {
                  "type": "listItem",
                  "content": [
                    {
                      "type": "paragraph",
                      "content": [{ "type": "text", "text": "Restart worker pods" }]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      "type": "orderedList",
      "attrs": { "order": 1 },
      "content": [
        {
          "type": "listItem",
          "content": [
            {
              "type": "paragraph",
              "content": [{ "type": "text", "text": "Drain unhealthy targets" }]
            }
          ]
        }
      ]
    },
    {
      "type": "taskList",
      "attrs": { "localId": "task-list-1" },
      "content": [
        {
          "type": "taskItem",
          "attrs": { "localId": "task-item-1", "state": "TODO" },
          "content": [{ "type": "text", "text": "Verify TLS cert" }]
        }
      ]
    },
    {
      "type": "decisionList",
      "attrs": { "localId": "decision-list-1" },
      "content": [
        {
          "type": "decisionItem",
          "attrs": { "localId": "decision-item-1", "state": "DECIDED" },
          "content": [{ "type": "text", "text": "Rollback release v2.4" }]
        }
      ]
    },
    {
      "type": "table",
      "attrs": { "isNumberColumnEnabled": false, "layout": "default" },
      "content": [
        {
          "type": "tableRow",
          "content": [
            {
              "type": "tableHeader",
              "content": [
                {
                  "type": "paragraph",
                  "content": [{ "type": "text", "text": "Component" }]
                }
              ]
            },
            {
              "type": "tableHeader",
              "content": [
                {
                  "type": "paragraph",
                  "content": [{ "type": "text", "text": "Details" }]
                }
              ]
            }
          ]
        },
        {
          "type": "tableRow",
          "content": [
            {
              "type": "tableCell",
              "content": [
                {
                  "type": "paragraph",
                  "content": [{ "type": "text", "text": "Charge Gateway" }]
                }
              ]
            },
            {
              "type": "tableCell",
              "content": [
                {
                  "type": "nestedExpand",
                  "attrs": { "title": "Raw Stacktrace" },
                  "content": [
                    {
                      "type": "paragraph",
                      "content": [{ "type": "text", "text": "TimeoutError after 5000ms" }]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      "type": "codeBlock",
      "attrs": { "language": "typescript" },
      "content": [{ "type": "text", "text": "const retryCount = 3;" }]
    },
    {
      "type": "expand",
      "attrs": { "title": "Artifacts" },
      "content": [
        {
          "type": "mediaSingle",
          "attrs": { "layout": "center" },
          "content": [
            {
              "type": "media",
              "attrs": {
                "type": "external",
                "url": "https://example.com/latency-graph.png",
                "alt": "Latency graph"
              }
            },
            {
              "type": "caption",
              "content": [{ "type": "text", "text": "Gateway latency spike" }]
            }
          ]
        },
        {
          "type": "mediaGroup",
          "content": [
            {
              "type": "media",
              "attrs": {
                "type": "file",
                "id": "11111111-1111-4111-8111-111111111111",
                "collection": "incident-files"
              }
            }
          ]
        }
      ]
    },
    {
      "type": "blockCard",
      "attrs": { "url": "https://status.example.com/incidents/42" }
    },
    {
      "type": "embedCard",
      "attrs": { "url": "https://example.com/dashboard", "layout": "wide", "width": 100 }
    }
  ]
}
```
