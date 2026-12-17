import { type AdfDiagnostic, type AdfNode, isAdfNode, isPlainRecord } from "./types.js";

const CODE_INCOMPATIBLE_MARKS = new Set([
  "strong",
  "em",
  "strike",
  "underline",
  "subsup",
  "textColor",
  "backgroundColor",
]);

const BLOCK_ONLY_CONTAINERS = new Set(["listItem", "tableCell", "tableHeader"]);

const INLINE_NODE_TYPES = new Set([
  "text",
  "mention",
  "date",
  "status",
  "emoji",
  "hardBreak",
  "inlineCard",
  "placeholder",
  "inlineExtension",
  "mediaInline",
]);

const VALID_STATUS_COLORS = new Set(["neutral", "purple", "blue", "red", "yellow", "green"]);

const CONFLUENCE_STAGE0_NODES = new Set([
  "layoutSection",
  "bodiedExtension",
  "multiBodiedExtension",
  "syncBlock",
  "bodiedSyncBlock",
]);

interface WalkContext {
  insideTableCell: boolean;
}

function getMarkTypes(node: AdfNode): string[] {
  if (!Array.isArray(node.marks)) {
    return [];
  }
  const types: string[] = [];
  for (const mark of node.marks) {
    if (isPlainRecord(mark) && typeof mark.type === "string") {
      types.push(mark.type);
    }
  }
  return types;
}

function checkTextNode(node: AdfNode, path: string, diagnostics: AdfDiagnostic[]): void {
  if (typeof node.text === "string" && node.text.length === 0) {
    diagnostics.push({
      severity: "error",
      code: "adf:empty-text",
      path: `${path}/text`,
      message: "Text node cannot have an empty string (minLength: 1).",
      hint: "Remove empty text nodes or use an empty paragraph { type: 'paragraph' } for a blank spacer line (minLength: 1).",
    });
  }

  const markTypes = getMarkTypes(node);
  if (markTypes.includes("code")) {
    const conflicting = markTypes.filter((m) => CODE_INCOMPATIBLE_MARKS.has(m));
    if (conflicting.length > 0) {
      diagnostics.push({
        severity: "error",
        code: "adf:code-mark-conflict",
        path: `${path}/marks`,
        message: `Mark 'code' cannot be combined with ${conflicting.join(", ")}.`,
        hint: "Use only 'code' (optionally with 'link' or 'annotation') and drop strong/em/strike/underline/subsup/textColor.",
      });
    }
  }
}

function checkCodeBlockNode(node: AdfNode, path: string, diagnostics: AdfDiagnostic[]): void {
  if (Array.isArray(node.marks) && node.marks.length > 0) {
    diagnostics.push({
      severity: "error",
      code: "adf:codeblock-marks",
      path: `${path}/marks`,
      message: "codeBlock cannot carry marks.",
      hint: "Remove the marks array from codeBlock.",
    });
  }

  if (!Array.isArray(node.content)) {
    return;
  }

  for (let i = 0; i < node.content.length; i += 1) {
    const child: unknown = node.content[i];
    if (isPlainRecord(child) && Array.isArray(child.marks) && child.marks.length > 0) {
      diagnostics.push({
        severity: "error",
        code: "adf:codeblock-marks",
        path: `${path}/content/${i}/marks`,
        message: "Text nodes inside codeBlock cannot carry marks.",
        hint: "Remove all marks (such as strong, link, or textColor) from text inside codeBlock.",
      });
    }
  }
}

function checkContainerChildren(node: AdfNode, path: string, diagnostics: AdfDiagnostic[]): void {
  if (!BLOCK_ONLY_CONTAINERS.has(node.type) || !Array.isArray(node.content)) {
    return;
  }
  for (let i = 0; i < node.content.length; i += 1) {
    const child: unknown = node.content[i];
    if (isAdfNode(child) && INLINE_NODE_TYPES.has(child.type)) {
      diagnostics.push({
        severity: "error",
        code: "adf:raw-text-in-container",
        path: `${path}/content/${i}`,
        message: `Inline node '${child.type}' cannot appear directly inside '${node.type}'.`,
        hint: `Wrap '${child.type}' in a block node such as { type: 'paragraph', content: [...] } inside ${node.type}.`,
      });
    }
  }
}

function checkDateNode(node: AdfNode, path: string, diagnostics: AdfDiagnostic[]): void {
  const attrs = isPlainRecord(node.attrs) ? node.attrs : undefined;
  const timestamp = attrs?.timestamp;
  if (typeof timestamp !== "string" || !/^\d+$/.test(timestamp)) {
    diagnostics.push({
      severity: "error",
      code: "adf:date-timestamp-format",
      path: `${path}/attrs/timestamp`,
      message: `date.attrs.timestamp must be a UTC epoch millisecond string (got ${JSON.stringify(timestamp)}).`,
      hint: "Convert dates with String(Date.UTC(year, monthIndex, day)), for example '1797724800000'.",
    });
  }
}

function checkStatusNode(node: AdfNode, path: string, diagnostics: AdfDiagnostic[]): void {
  const attrs = isPlainRecord(node.attrs) ? node.attrs : undefined;
  const color = attrs?.color;
  if (typeof color !== "string" || !VALID_STATUS_COLORS.has(color)) {
    diagnostics.push({
      severity: "error",
      code: "adf:status-invalid-color",
      path: `${path}/attrs/color`,
      message: `Invalid status.attrs.color ${JSON.stringify(color)}.`,
      hint: "Use one of: neutral, purple, blue, red, yellow, green.",
    });
  }
}

function inspectNode(
  node: AdfNode,
  path: string,
  context: WalkContext,
  diagnostics: AdfDiagnostic[],
): void {
  if (node.type === "text") {
    checkTextNode(node, path, diagnostics);
  } else if (node.type === "codeBlock") {
    checkCodeBlockNode(node, path, diagnostics);
  } else if (node.type === "date") {
    checkDateNode(node, path, diagnostics);
  } else if (node.type === "status") {
    checkStatusNode(node, path, diagnostics);
  }

  if (context.insideTableCell && node.type === "expand") {
    diagnostics.push({
      severity: "error",
      code: "adf:expand-in-table-cell",
      path,
      message: "Node 'expand' is not allowed inside tableCell or tableHeader.",
      hint: "Use 'nestedExpand' instead of 'expand' inside table cells.",
    });
  }

  if (CONFLUENCE_STAGE0_NODES.has(node.type)) {
    diagnostics.push({
      severity: "warning",
      code: "adf:confluence-stage0-node",
      path,
      message: `Node '${node.type}' is a Confluence or stage-0 ADF node and may be rejected by Jira Cloud REST v3.`,
      hint: "Prefer standard Jira block nodes (paragraph, panel, table, expand) for Jira issue descriptions and comments.",
    });
  }

  checkContainerChildren(node, path, diagnostics);

  if (!Array.isArray(node.content)) {
    return;
  }

  const childContext: WalkContext = {
    insideTableCell:
      context.insideTableCell || node.type === "tableCell" || node.type === "tableHeader",
  };
  for (let i = 0; i < node.content.length; i += 1) {
    const child: unknown = node.content[i];
    if (isAdfNode(child)) {
      inspectNode(child, `${path}/content/${i}`, childContext, diagnostics);
    }
  }
}

/**
 * Walk an ADF document AST and collect actionable Jira Cloud REST v3 errors and warnings.
 */
export function collectAdfAstDiagnostics(doc: unknown): AdfDiagnostic[] {
  if (!isAdfNode(doc)) {
    return [];
  }
  const diagnostics: AdfDiagnostic[] = [];
  inspectNode(doc, "#", { insideTableCell: false }, diagnostics);
  return diagnostics;
}
