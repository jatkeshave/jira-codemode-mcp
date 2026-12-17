---
name: jira-codemode-adf
description: "Use when writing Jira Cloud ADF payloads, fixing 400 INVALID_INPUT errors on description, comment, or worklog fields, exporting ADF, or skipping validation."
metadata:
  adf_format_version: "1"
  adf_schema_stage: "full"
  atlaskit_adf_schema_version: "57.7.85"
  schema_sha256: "ebec568f163a5ff05261b115b24b11d24767d8276e0965dae5f782619f1cf6a7"
---

# Jira Code Mode ADF v1

Platform v3 rich-text fields require ADF v1 JSON: `{"version":1,"type":"doc","content":[...]}`.

Validate every ADF payload before sending it to Jira.

## CLI

Run [adf-cli.mjs](./scripts/adf-cli.mjs) with Node.js to validate or export ADF JSON.

```bash
node <skill-dir>/scripts/adf-cli.mjs validate payload.json --json
node <skill-dir>/scripts/adf-cli.mjs export payload.json --format markdown
```

## Endpoints

Platform v3 base path: `/rest/api/3`.

|Surface|Payload|Paths|
|---|---|---|
|Platform v3 issues & transitions|ADF `doc`|`/issue`, `/issue/bulk`, `/issue/{key}`, `/issue/{key}/transitions`|
|Platform v3 comments, worklogs, links|ADF `doc`|`/issue/{key}/comment`, `/issue/{key}/comment/{id}`, `/issue/{key}/worklog`, `/issue/{key}/worklog/{id}`, `/issueLink`|
|Platform v3 bulk move & edit|`MandatoryFieldValueForADF`, `adfValue`|`/bulk/issues/move`, `/bulk/issues/fields`|
|JSM request comment|Plain `string`|`/rest/servicedeskapi/request/{issueIdOrKey}/comment`|

## Top Traps

- Never write empty `text: ""`. Use an empty `paragraph`.
- Never combine `code` mark with `strong`, `em`, `strike`, `underline`, `subsup`, or `textColor`.
- Never place marks inside `codeBlock`.
- Wrap `listItem`, `tableCell`, and `tableHeader` text in blocks.
- Use `nestedExpand` inside table cells, not `expand`.
- Set `date.attrs.timestamp` to a UTC epoch millisecond string.
- Set `status.attrs.color` to `neutral|purple|blue|red|yellow|green`.
- Fetch `accountId` before creating `mention` nodes.

## Rationalizations & Red Flags

|Excuse|Reality|
|---|---|
|"JSON braces match"|Valid JSON fails Jira `400 INVALID_INPUT` on ADF traps.|
|"Validation delays war room"|`node <skill-dir>/scripts/adf-cli.mjs validate` runs locally in milliseconds.|
|"Jira 400 shows the bug"|Jira returns opaque `400` errors and wastes round trips.|
|"All Jira endpoints take ADF"|JSM `/rest/servicedeskapi/request/{issueIdOrKey}/comment` takes a string.|

Red flags: skipping `node <skill-dir>/scripts/adf-cli.mjs validate`, hand-writing exporters, or calling `PUT` without reading first.

## References

- [Block Nodes](./references/block-nodes.md): 16 top-level blocks, 9 child blocks.
- [Inline Nodes and Marks](./references/inline-and-marks.md): 8 inline nodes, 12 marks, mark rules.
- [Jira Code Mode Patterns](./references/jira-codemode-patterns.md): 10 Platform v3 endpoints, JSM contrast, read-update-write recipes.
