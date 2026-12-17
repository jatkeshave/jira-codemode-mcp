# ADF v1 Inline Nodes and Marks

## Contents

- [Inline Nodes (8)](#inline-nodes-8)
- [Marks (12)](#marks-12)
- [Mark Exclusivity Matrix](#mark-exclusivity-matrix)
- [Jira vs Confluence and Stage-0 Caveats](#jira-vs-confluence-and-stage-0-caveats)
- [Valid Inline and Marks Document](#valid-inline-and-marks-document)

## Inline Nodes (8)

Inline nodes live inside `paragraph`, `heading`, `taskItem`, `decisionItem`, and `caption`.

| Type          | Required Fields                     | Key Attributes & Traps                                                                                   |
| ------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `text`        | `type`, `text`                      | `text` needs `minLength: 1`. Never emit `text: ""`.                                                      |
| `hardBreak`   | `type`                              | Optional `attrs.text` (`"\n"`). Represents an inline line break.                                         |
| `mention`     | `type`, `attrs.id`                  | `attrs.id` requires an Atlassian `accountId`. Optional `text`, `userType` (`DEFAULT`, `SPECIAL`, `APP`). |
| `date`        | `type`, `attrs.timestamp`           | `timestamp` must be a UTC epoch millisecond string (`"1797724800000"`).                                  |
| `status`      | `type`, `attrs.text`, `attrs.color` | Use `neutral`, `purple`, `blue`, `red`, `yellow`, or `green` in Jira.                                    |
| `emoji`       | `type`, `attrs.shortName`           | Example: `":white_check_mark:"`. Optional `id` and fallback `text`.                                      |
| `inlineCard`  | `type`, `attrs`                     | Needs `attrs.url` or `attrs.data` for a Jira Smart Link.                                                 |
| `placeholder` | `type`, `attrs.text`                | Template prompt string shown inside an empty editor slot.                                                |

Schema note: the full schema also lists `mediaInline` (`id`, `collection`) and `inlineExtension` (`extensionKey`, `extensionType`).

## Marks (12)

Marks style `text` nodes or attach block-level layout metadata to `paragraph` and `heading`.

| Mark              | Target Node            | Attributes                                          | Notes                                                  |
| ----------------- | ---------------------- | --------------------------------------------------- | ------------------------------------------------------ |
| `strong`          | `text`                 | None                                                | Bold text style.                                       |
| `em`              | `text`                 | None                                                | Italic text style.                                     |
| `strike`          | `text`                 | None                                                | Strikethrough text style.                              |
| `underline`       | `text`                 | None                                                | Underline text style.                                  |
| `subsup`          | `text`                 | `attrs.type`: `sub` or `sup`                        | Subscript or superscript text.                         |
| `textColor`       | `text`                 | `attrs.color`: `#RRGGBB`                            | Six-digit hex color string.                            |
| `backgroundColor` | `text`                 | `attrs.color`: `#RRGGBB`                            | Text highlight hex color string.                       |
| `link`            | `text`, `media*`       | `attrs.href` required                               | Optional `title`, `id`, `collection`, `occurrenceKey`. |
| `code`            | `text`                 | None                                                | Inline monospace code. Excludes formatting marks.      |
| `annotation`      | `text`, `media*`       | `attrs.id`, `attrs.annotationType: "inlineComment"` | Inline comment anchor.                                 |
| `alignment`       | `paragraph`, `heading` | `attrs.align`: `center` or `end`                    | Root or table cell blocks only.                        |
| `indentation`     | `paragraph`, `heading` | `attrs.level`: `1` through `6`                      | Root or heading blocks only.                           |

Schema note: the full schema also defines `breakout`, `border`, `dataConsumer`, `fragment`, and `fontSize`.

## Mark Exclusivity Matrix

Follow these mark rules to avoid `400 INVALID_INPUT` errors.

| Rule                 | Allowed Combination                                                                                           | Forbidden Combination                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `code` on `text`     | `code` alone, or with `link` and `annotation`                                                                 | `code` with `strong`, `em`, `strike`, `underline`, `subsup`, `textColor`, `backgroundColor` |
| Formatting on `text` | Combine `strong`, `em`, `strike`, `underline`, `subsup`, `textColor`, `backgroundColor`, `link`, `annotation` | Mixing any formatting mark with `code`                                                      |
| `codeBlock`          | Zero marks on child `text` and `codeBlock`                                                                    | Any mark inside `codeBlock`                                                                 |
| Block marks          | `alignment` OR `indentation` on root `paragraph` and `heading`                                                | Combining `alignment` and `indentation` on one block                                        |
| Nested containers    | No `alignment` or `indentation` inside `panel`, `blockquote`, `listItem`, `nestedExpand`                      | Block alignment or indentation inside lists, quotes, or panels                              |

## Jira vs Confluence and Stage-0 Caveats

Jira Cloud REST v3 enforces stricter rules than the full `@atlaskit/adf-schema` file used across Confluence.

- Never send `layoutSection`, `bodiedExtension`, `multiBodiedExtension`, `syncBlock`, or `bodiedSyncBlock` to standard Jira issue fields.
- Never use hex values in `status.attrs.color` for Jira fields. Use `neutral`, `purple`, `blue`, `red`, `yellow`, or `green`.
- Avoid `annotation`, `breakout`, `border`, `dataConsumer`, `fragment`, and `fontSize` in Jira issue descriptions unless a Jira app owns them.
- Never pass `marks` on `codeBlock` when targeting Jira Cloud REST v3.

## Valid Inline and Marks Document

The document below passes both `@atlaskit/adf-schema` and Jira AST checks.

```json
{
  "version": 1,
  "type": "doc",
  "content": [
    {
      "type": "paragraph",
      "marks": [{ "type": "alignment", "attrs": { "align": "center" } }],
      "content": [
        { "type": "text", "text": "Incident Status: ", "marks": [{ "type": "strong" }] },
        { "type": "status", "attrs": { "text": "DEGRADED", "color": "yellow" } }
      ]
    },
    {
      "type": "paragraph",
      "content": [
        { "type": "text", "text": "Failing endpoint: " },
        {
          "type": "text",
          "text": "POST /v1/charge",
          "marks": [
            { "type": "code" },
            { "type": "link", "attrs": { "href": "https://runbook.internal/charge" } }
          ]
        },
        { "type": "hardBreak" },
        { "type": "text", "text": "Owner: " },
        {
          "type": "mention",
          "attrs": { "id": "557058:11111111-1111-4111-8111-111111111111", "text": "@Alice" }
        },
        { "type": "text", "text": " Target date: " },
        { "type": "date", "attrs": { "timestamp": "1797724800000" } },
        { "type": "text", "text": " " },
        { "type": "emoji", "attrs": { "shortName": ":warning:", "text": "⚠️" } }
      ]
    },
    {
      "type": "paragraph",
      "content": [
        {
          "type": "text",
          "text": "Highlighted note",
          "marks": [
            { "type": "em" },
            { "type": "underline" },
            { "type": "textColor", "attrs": { "color": "#BF2600" } },
            { "type": "backgroundColor", "attrs": { "color": "#FFFAE6" } }
          ]
        },
        { "type": "text", "text": " H" },
        {
          "type": "text",
          "text": "2",
          "marks": [{ "type": "subsup", "attrs": { "type": "sub" } }]
        },
        { "type": "text", "text": "O " },
        { "type": "text", "text": "deprecated", "marks": [{ "type": "strike" }] },
        { "type": "text", "text": " " },
        { "type": "inlineCard", "attrs": { "url": "https://status.example.com/incidents/42" } },
        { "type": "text", "text": " " },
        { "type": "placeholder", "attrs": { "text": "Add follow-up owner" } }
      ]
    }
  ]
}
```
