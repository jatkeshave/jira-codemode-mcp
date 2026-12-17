import {
  type AdfDocument,
  type AdfNode,
  extractRawNodeText,
  formatAdfTimestamp,
  getAttrNumber,
  getAttrString,
  isAdfNode,
  sanitizeSafeUrl,
} from "../types.js";

function renderInline(node: AdfNode): string {
  switch (node.type) {
    case "text":
      return node.text ?? "";
    case "hardBreak":
      return "\n";
    case "mention": {
      const text = getAttrString(node, "text");
      if (text) {
        return text;
      }
      const id = getAttrString(node, "id");
      return id ? `@${id}` : "@mention";
    }
    case "date":
      return formatAdfTimestamp(getAttrString(node, "timestamp"));
    case "status":
      return `[${getAttrString(node, "text") ?? ""}]`;
    case "emoji":
      return getAttrString(node, "text") ?? getAttrString(node, "shortName") ?? "";
    case "inlineCard": {
      const url = getAttrString(node, "url");
      return sanitizeSafeUrl(url) ?? url ?? "[card]";
    }
    case "placeholder":
      return getAttrString(node, "text") ?? "";
    case "inlineExtension":
      return (
        getAttrString(node, "text") ?? `[${getAttrString(node, "extensionKey") ?? "extension"}]`
      );
    case "mediaInline":
      return `[media: ${getAttrString(node, "alt") ?? getAttrString(node, "id") ?? "file"}]`;
    default:
      return Array.isArray(node.content) ? renderInlineList(node.content) : "";
  }
}

function renderInlineList(nodes: readonly AdfNode[] | undefined): string {
  if (!Array.isArray(nodes)) {
    return "";
  }
  return nodes.map((child) => (isAdfNode(child) ? renderInline(child) : "")).join("");
}

function indentLines(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((line) => (line.length > 0 ? `${prefix}${line}` : prefix.trimEnd()))
    .join("\n");
}

function renderListItems(
  items: readonly AdfNode[] | undefined,
  depth: number,
  orderedStart?: number,
): string {
  if (!Array.isArray(items)) {
    return "";
  }
  const indent = "  ".repeat(depth);
  const lines: string[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!isAdfNode(item)) {
      continue;
    }
    const marker = orderedStart !== undefined ? `${orderedStart + i}.` : "-";
    const children = Array.isArray(item.content) ? item.content : [];
    const first = children[0];
    const firstText =
      first && isAdfNode(first) ? renderBlock(first, depth + 1).replace(/\n/g, " ") : "";
    lines.push(`${indent}${marker} ${firstText}`.trimEnd());

    for (let j = 1; j < children.length; j += 1) {
      const child = children[j];
      if (!isAdfNode(child)) {
        continue;
      }
      const rendered = renderBlock(child, depth + 1);
      if (rendered.length > 0) {
        lines.push(rendered);
      }
    }
  }

  return lines.join("\n");
}

function renderTaskList(node: AdfNode, depth: number): string {
  const children = Array.isArray(node.content) ? node.content : [];
  const indent = "  ".repeat(depth);
  const lines: string[] = [];

  for (const child of children) {
    if (!isAdfNode(child)) {
      continue;
    }
    if (child.type === "taskList") {
      lines.push(renderTaskList(child, depth + 1));
      continue;
    }
    const done = getAttrString(child, "state") === "DONE";
    const checkbox = done ? "[x]" : "[ ]";
    const body =
      child.type === "blockTaskItem"
        ? renderBlockList(child.content, depth + 1)
        : renderInlineList(child.content);
    lines.push(`${indent}${checkbox} ${body}`.trimEnd());
  }

  return lines.join("\n");
}

function renderTable(node: AdfNode): string {
  const rows = Array.isArray(node.content) ? node.content : [];
  const renderedRows: string[] = [];

  for (const row of rows) {
    if (!isAdfNode(row) || !Array.isArray(row.content)) {
      continue;
    }
    const cells = row.content.map((cell) =>
      isAdfNode(cell) ? renderBlockList(cell.content, 0).replace(/\n+/g, " ") : "",
    );
    renderedRows.push(cells.join(" | "));
  }

  return renderedRows.join("\n");
}

function renderMediaNode(node: AdfNode): string {
  const label =
    getAttrString(node, "alt") ?? getAttrString(node, "url") ?? getAttrString(node, "id") ?? "file";
  return `[media: ${label}]`;
}

function renderBlock(node: AdfNode, depth: number): string {
  switch (node.type) {
    case "paragraph":
    case "heading":
    case "caption":
      return renderInlineList(node.content);
    case "blockquote":
      return indentLines(renderBlockList(node.content, depth), "> ");
    case "codeBlock":
      return extractRawNodeText(node);
    case "bulletList":
      return renderListItems(node.content, depth);
    case "orderedList":
      return renderListItems(node.content, depth, getAttrNumber(node, "order") ?? 1);
    case "taskList":
      return renderTaskList(node, depth);
    case "decisionList":
      return (node.content ?? [])
        .map((item) => `[DECISION] ${renderInlineList(item.content)}`)
        .join("\n");
    case "panel": {
      const panelType = (getAttrString(node, "panelType") ?? "info").toUpperCase();
      const body = renderBlockList(node.content, depth);
      return body.length > 0 ? `[${panelType}]\n${body}` : `[${panelType}]`;
    }
    case "rule":
      return "---";
    case "table":
      return renderTable(node);
    case "expand":
    case "nestedExpand": {
      const title = getAttrString(node, "title");
      const body = renderBlockList(node.content, depth);
      return title ? `[${title}]\n${body}` : body;
    }
    case "mediaSingle":
    case "mediaGroup":
      return renderBlockList(node.content, depth);
    case "media":
      return renderMediaNode(node);
    case "blockCard":
    case "embedCard": {
      const url = getAttrString(node, "url");
      return sanitizeSafeUrl(url) ?? url ?? "[card]";
    }
    case "layoutSection":
    case "layoutColumn":
    case "bodiedExtension":
    case "multiBodiedExtension":
    case "bodiedSyncBlock":
      return renderBlockList(node.content, depth);
    case "extension":
    case "syncBlock":
      return getAttrString(node, "text") ?? `[${getAttrString(node, "extensionKey") ?? node.type}]`;
    default:
      return Array.isArray(node.content)
        ? renderBlockList(node.content, depth)
        : renderInline(node);
  }
}

function renderBlockList(nodes: readonly AdfNode[] | undefined, depth: number): string {
  if (!Array.isArray(nodes)) {
    return "";
  }
  const blocks: string[] = [];
  for (const child of nodes) {
    if (!isAdfNode(child)) {
      continue;
    }
    const rendered = renderBlock(child, depth);
    if (rendered.length > 0) {
      blocks.push(rendered);
    }
  }
  return blocks.join("\n\n");
}

/**
 * Convert an ADF v1 document to plain readable text.
 */
export function exportAdfToText(doc: AdfDocument): string {
  return renderBlockList(doc.content, 0);
}
