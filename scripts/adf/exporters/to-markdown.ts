import {
  type AdfDocument,
  type AdfMark,
  type AdfNode,
  extractRawNodeText,
  formatAdfTimestamp,
  getAttrNumber,
  getAttrString,
  isAdfNode,
  isPlainRecord,
  sanitizeMediaUrl,
  sanitizeSafeUrl,
} from "../types.js";

function wrapBacktickCode(text: string): string {
  const matches = text.match(/`+/g);
  const maxRun = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  const fence = "`".repeat(maxRun + 1);
  const needsPadding = text.startsWith("`") || text.endsWith("`");
  return needsPadding ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function applyMarkdownMarks(rawText: string, marks: readonly AdfMark[] | undefined): string {
  if (!Array.isArray(marks) || marks.length === 0) {
    return rawText;
  }

  let output = marks.some((m) => m.type === "code") ? wrapBacktickCode(rawText) : rawText;

  for (const mark of marks) {
    if (!isPlainRecord(mark)) {
      continue;
    }
    switch (mark.type) {
      case "code":
        break;
      case "strong":
        output = `**${output}**`;
        break;
      case "em":
        output = `*${output}*`;
        break;
      case "strike":
        output = `~~${output}~~`;
        break;
      case "underline":
        output = `<u>${output}</u>`;
        break;
      case "subsup": {
        const kind = isPlainRecord(mark.attrs) ? mark.attrs.type : undefined;
        output = kind === "sub" ? `~${output}~` : `^${output}^`;
        break;
      }
      case "link": {
        const href = isPlainRecord(mark.attrs) ? sanitizeSafeUrl(mark.attrs.href) : undefined;
        if (href) {
          const title =
            isPlainRecord(mark.attrs) && typeof mark.attrs.title === "string"
              ? ` "${mark.attrs.title.replace(/"/g, '\\"')}"`
              : "";
          output = `[${output}](${href}${title})`;
        }
        break;
      }
      default:
        break;
    }
  }

  return output;
}

function renderInline(node: AdfNode): string {
  switch (node.type) {
    case "text":
      return applyMarkdownMarks(node.text ?? "", node.marks);
    case "hardBreak":
      return "  \n";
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
      return `\`[${getAttrString(node, "text") ?? ""}]\``;
    case "emoji":
      return getAttrString(node, "text") ?? getAttrString(node, "shortName") ?? "";
    case "inlineCard": {
      const safeUrl = sanitizeSafeUrl(getAttrString(node, "url"));
      return safeUrl ? `[${safeUrl}](${safeUrl})` : "[card]";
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

function prefixQuoteLines(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.length > 0 ? `> ${line}` : ">"))
    .join("\n");
}

function renderCodeBlock(node: AdfNode): string {
  const rawCode = extractRawNodeText(node);
  const matches = rawCode.match(/`{3,}/g);
  const maxFence = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  const fence = "`".repeat(Math.max(3, maxFence + 1));
  const rawLanguage = getAttrString(node, "language") ?? "";
  const safeLanguage = rawLanguage.replace(/[^A-Za-z0-9_+.-]/g, "");
  return `${fence}${safeLanguage}\n${rawCode}\n${fence}`;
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
    const firstLine = first && isAdfNode(first) ? renderBlock(first, depth + 1) : "";
    lines.push(`${indent}${marker} ${firstLine}`.trimEnd());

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
    const checked = getAttrString(child, "state") === "DONE" ? "x" : " ";
    const body =
      child.type === "blockTaskItem"
        ? renderBlockList(child.content, depth + 1).replace(/\n+/g, " ")
        : renderInlineList(child.content);
    lines.push(`${indent}- [${checked}] ${body}`.trimEnd());
  }

  return lines.join("\n");
}

function escapeTableCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n+/g, "<br>");
}

function renderTable(node: AdfNode): string {
  const rows = Array.isArray(node.content) ? node.content.filter(isAdfNode) : [];
  if (rows.length === 0) {
    return "";
  }

  const parsedRows = rows.map((row) => {
    const cells = Array.isArray(row.content) ? row.content.filter(isAdfNode) : [];
    return {
      isHeaderRow: cells.length > 0 && cells.every((cell) => cell.type === "tableHeader"),
      values: cells.map((cell) => escapeTableCell(renderBlockList(cell.content, 0))),
    };
  });

  const colCount = Math.max(1, ...parsedRows.map((row) => row.values.length));
  const normalizeRow = (values: readonly string[]): string => {
    const padded = [...values];
    while (padded.length < colCount) {
      padded.push("");
    }
    return `| ${padded.join(" | ")} |`;
  };
  const separator = `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`;

  const lines: string[] = [];
  const first = parsedRows[0];
  if (first?.isHeaderRow) {
    lines.push(normalizeRow(first.values));
    lines.push(separator);
    for (let i = 1; i < parsedRows.length; i += 1) {
      const row = parsedRows[i];
      if (row) {
        lines.push(normalizeRow(row.values));
      }
    }
  } else {
    lines.push(normalizeRow([]));
    lines.push(separator);
    for (const row of parsedRows) {
      lines.push(normalizeRow(row.values));
    }
  }

  return lines.join("\n");
}

function renderMediaNode(node: AdfNode): string {
  const safeUrl = sanitizeMediaUrl(getAttrString(node, "url"));
  const alt = getAttrString(node, "alt") ?? getAttrString(node, "id") ?? "media";
  return safeUrl ? `![${alt}](${safeUrl})` : `[media: ${alt}]`;
}

function renderBlock(node: AdfNode, depth: number): string {
  switch (node.type) {
    case "paragraph":
      return renderInlineList(node.content);
    case "heading": {
      const rawLevel = getAttrNumber(node, "level") ?? 1;
      const level = Math.min(6, Math.max(1, Math.trunc(rawLevel)));
      return `${"#".repeat(level)} ${renderInlineList(node.content)}`.trimEnd();
    }
    case "blockquote":
      return prefixQuoteLines(renderBlockList(node.content, depth));
    case "codeBlock":
      return renderCodeBlock(node);
    case "bulletList":
      return renderListItems(node.content, depth);
    case "orderedList":
      return renderListItems(node.content, depth, getAttrNumber(node, "order") ?? 1);
    case "taskList":
      return renderTaskList(node, depth);
    case "decisionList":
      return (node.content ?? [])
        .map((item) => `- [DECISION] ${renderInlineList(item.content)}`)
        .join("\n");
    case "panel": {
      const panelType = (getAttrString(node, "panelType") ?? "info").toUpperCase();
      const body = renderBlockList(node.content, depth);
      return prefixQuoteLines(
        body.length > 0 ? `**${panelType}:**\n\n${body}` : `**${panelType}**`,
      );
    }
    case "rule":
      return "---";
    case "table":
      return renderTable(node);
    case "expand":
    case "nestedExpand": {
      const title = getAttrString(node, "title") ?? "Details";
      const body = renderBlockList(node.content, depth);
      return prefixQuoteLines(body.length > 0 ? `**${title}**\n\n${body}` : `**${title}**`);
    }
    case "mediaSingle":
    case "mediaGroup":
      return renderBlockList(node.content, depth);
    case "media":
      return renderMediaNode(node);
    case "caption":
      return `*${renderInlineList(node.content)}*`;
    case "blockCard":
    case "embedCard": {
      const safeUrl = sanitizeSafeUrl(getAttrString(node, "url"));
      return safeUrl ? `[${safeUrl}](${safeUrl})` : "[card]";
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
 * Convert an ADF v1 document to GitHub-flavored Markdown.
 */
export function exportAdfToMarkdown(doc: AdfDocument): string {
  return renderBlockList(doc.content, 0);
}
