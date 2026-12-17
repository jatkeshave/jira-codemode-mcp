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

const SAFE_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function applyHtmlMarks(rawText: string, marks: readonly AdfMark[] | undefined): string {
  let output = escapeHtml(rawText);
  if (!Array.isArray(marks) || marks.length === 0) {
    return output;
  }

  for (const mark of marks) {
    if (!isPlainRecord(mark)) {
      continue;
    }
    switch (mark.type) {
      case "code":
        output = `<code>${output}</code>`;
        break;
      case "strong":
        output = `<strong>${output}</strong>`;
        break;
      case "em":
        output = `<em>${output}</em>`;
        break;
      case "strike":
        output = `<s>${output}</s>`;
        break;
      case "underline":
        output = `<u>${output}</u>`;
        break;
      case "subsup": {
        const tag = isPlainRecord(mark.attrs) && mark.attrs.type === "sub" ? "sub" : "sup";
        output = `<${tag}>${output}</${tag}>`;
        break;
      }
      case "textColor": {
        const color = isPlainRecord(mark.attrs) ? mark.attrs.color : undefined;
        if (typeof color === "string" && SAFE_HEX_COLOR_RE.test(color)) {
          output = `<span style="color: ${color}">${output}</span>`;
        }
        break;
      }
      case "backgroundColor": {
        const color = isPlainRecord(mark.attrs) ? mark.attrs.color : undefined;
        if (typeof color === "string" && SAFE_HEX_COLOR_RE.test(color)) {
          output = `<span style="background-color: ${color}">${output}</span>`;
        }
        break;
      }
      case "link": {
        const href = isPlainRecord(mark.attrs) ? sanitizeSafeUrl(mark.attrs.href) : undefined;
        if (href) {
          const titleAttr =
            isPlainRecord(mark.attrs) && typeof mark.attrs.title === "string"
              ? ` title="${escapeHtml(mark.attrs.title)}"`
              : "";
          output = `<a href="${escapeHtml(href)}"${titleAttr}>${output}</a>`;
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
      return applyHtmlMarks(node.text ?? "", node.marks);
    case "hardBreak":
      return "<br>";
    case "mention": {
      const id = escapeHtml(getAttrString(node, "id") ?? "");
      const label = escapeHtml(getAttrString(node, "text") ?? (id ? `@${id}` : "@mention"));
      return `<span class="adf-mention" data-id="${id}">${label}</span>`;
    }
    case "date": {
      const iso = escapeHtml(formatAdfTimestamp(getAttrString(node, "timestamp")));
      return `<time datetime="${iso}">${iso}</time>`;
    }
    case "status": {
      const color = escapeHtml(getAttrString(node, "color") ?? "neutral");
      const text = escapeHtml(getAttrString(node, "text") ?? "");
      return `<span class="adf-status" data-color="${color}">${text}</span>`;
    }
    case "emoji": {
      const text = getAttrString(node, "text") ?? getAttrString(node, "shortName") ?? "";
      return `<span class="adf-emoji">${escapeHtml(text)}</span>`;
    }
    case "inlineCard": {
      const safeUrl = sanitizeSafeUrl(getAttrString(node, "url"));
      if (safeUrl) {
        const escaped = escapeHtml(safeUrl);
        return `<a class="adf-inline-card" href="${escaped}">${escaped}</a>`;
      }
      return '<span class="adf-inline-card">[card]</span>';
    }
    case "placeholder":
      return `<span class="adf-placeholder">${escapeHtml(getAttrString(node, "text") ?? "")}</span>`;
    case "inlineExtension": {
      const label =
        getAttrString(node, "text") ?? getAttrString(node, "extensionKey") ?? "extension";
      return `<span class="adf-extension">${escapeHtml(label)}</span>`;
    }
    case "mediaInline": {
      const label = getAttrString(node, "alt") ?? getAttrString(node, "id") ?? "file";
      return `<span class="adf-media-inline">${escapeHtml(label)}</span>`;
    }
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

function renderList(node: AdfNode, tag: "ul" | "ol"): string {
  const items = Array.isArray(node.content) ? node.content : [];
  const startAttr =
    tag === "ol" && getAttrNumber(node, "order") !== undefined && getAttrNumber(node, "order") !== 1
      ? ` start="${Math.max(0, Math.trunc(getAttrNumber(node, "order") ?? 1))}"`
      : "";
  const renderedItems = items
    .filter(isAdfNode)
    .map((item) => `<li>${renderBlockList(item.content)}</li>`)
    .join("");
  return `<${tag}${startAttr}>${renderedItems}</${tag}>`;
}

function renderTaskList(node: AdfNode): string {
  const children = Array.isArray(node.content) ? node.content.filter(isAdfNode) : [];
  const itemsHtml = children
    .map((child) => {
      if (child.type === "taskList") {
        return `<li>${renderTaskList(child)}</li>`;
      }
      const state = getAttrString(child, "state") ?? "TODO";
      const checkedAttr = state === "DONE" ? " checked" : "";
      const body =
        child.type === "blockTaskItem"
          ? renderBlockList(child.content)
          : renderInlineList(child.content);
      return `<li data-state="${escapeHtml(state)}"><input type="checkbox" disabled${checkedAttr}> ${body}</li>`;
    })
    .join("");
  return `<ul class="adf-task-list">${itemsHtml}</ul>`;
}

function renderTableCell(cell: AdfNode): string {
  const tag = cell.type === "tableHeader" ? "th" : "td";
  const attrs: string[] = [];
  const colspan = getAttrNumber(cell, "colspan");
  const rowspan = getAttrNumber(cell, "rowspan");
  if (colspan && colspan > 1) {
    attrs.push(`colspan="${Math.trunc(colspan)}"`);
  }
  if (rowspan && rowspan > 1) {
    attrs.push(`rowspan="${Math.trunc(rowspan)}"`);
  }
  const attrSuffix = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
  return `<${tag}${attrSuffix}>${renderBlockList(cell.content)}</${tag}>`;
}

function renderTable(node: AdfNode): string {
  const rows = Array.isArray(node.content) ? node.content.filter(isAdfNode) : [];
  const headerRows: string[] = [];
  const bodyRows: string[] = [];

  for (const row of rows) {
    const cells = Array.isArray(row.content) ? row.content.filter(isAdfNode) : [];
    const cellsHtml = cells.map(renderTableCell).join("");
    const rowHtml = `<tr>${cellsHtml}</tr>`;
    if (
      headerRows.length === 0 &&
      bodyRows.length === 0 &&
      cells.some((c) => c.type === "tableHeader")
    ) {
      headerRows.push(rowHtml);
    } else {
      bodyRows.push(rowHtml);
    }
  }

  const headHtml = headerRows.length > 0 ? `<thead>${headerRows.join("")}</thead>` : "";
  const bodyHtml = bodyRows.length > 0 ? `<tbody>${bodyRows.join("")}</tbody>` : "";
  return `<table>${headHtml}${bodyHtml}</table>`;
}

function renderMedia(node: AdfNode): string {
  const safeUrl = sanitizeMediaUrl(getAttrString(node, "url"));
  const alt = escapeHtml(getAttrString(node, "alt") ?? getAttrString(node, "id") ?? "media");
  return safeUrl
    ? `<img src="${escapeHtml(safeUrl)}" alt="${alt}">`
    : `<span class="adf-media">[media: ${alt}]</span>`;
}

function renderBlock(node: AdfNode): string {
  switch (node.type) {
    case "paragraph":
      return `<p>${renderInlineList(node.content)}</p>`;
    case "heading": {
      const level = Math.min(6, Math.max(1, Math.trunc(getAttrNumber(node, "level") ?? 1)));
      return `<h${level}>${renderInlineList(node.content)}</h${level}>`;
    }
    case "blockquote":
      return `<blockquote>${renderBlockList(node.content)}</blockquote>`;
    case "codeBlock": {
      const rawLang = (getAttrString(node, "language") ?? "").replace(/[^A-Za-z0-9_+.-]/g, "");
      const classAttr = rawLang ? ` class="language-${escapeHtml(rawLang)}"` : "";
      return `<pre><code${classAttr}>${escapeHtml(extractRawNodeText(node))}</code></pre>`;
    }
    case "bulletList":
      return renderList(node, "ul");
    case "orderedList":
      return renderList(node, "ol");
    case "taskList":
      return renderTaskList(node);
    case "decisionList": {
      const items = (node.content ?? [])
        .filter(isAdfNode)
        .map((item) => `<li>${renderInlineList(item.content)}</li>`)
        .join("");
      return `<ul class="adf-decision-list">${items}</ul>`;
    }
    case "panel": {
      const panelType = escapeHtml(getAttrString(node, "panelType") ?? "info");
      return `<div class="adf-panel" data-panel-type="${panelType}">${renderBlockList(node.content)}</div>`;
    }
    case "rule":
      return "<hr>";
    case "table":
      return renderTable(node);
    case "expand":
    case "nestedExpand": {
      const title = escapeHtml(getAttrString(node, "title") ?? "Details");
      return `<details><summary>${title}</summary>${renderBlockList(node.content)}</details>`;
    }
    case "mediaSingle":
    case "mediaGroup":
      return `<figure class="adf-media-group">${renderBlockList(node.content)}</figure>`;
    case "media":
      return renderMedia(node);
    case "caption":
      return `<figcaption>${renderInlineList(node.content)}</figcaption>`;
    case "blockCard":
    case "embedCard": {
      const safeUrl = sanitizeSafeUrl(getAttrString(node, "url"));
      if (safeUrl) {
        const escaped = escapeHtml(safeUrl);
        return `<div class="adf-card"><a href="${escaped}">${escaped}</a></div>`;
      }
      return '<div class="adf-card">[card]</div>';
    }
    case "layoutSection":
      return `<div class="adf-layout-section">${renderBlockList(node.content)}</div>`;
    case "layoutColumn":
      return `<div class="adf-layout-column">${renderBlockList(node.content)}</div>`;
    case "bodiedExtension":
    case "multiBodiedExtension":
    case "bodiedSyncBlock":
      return `<div class="adf-extension">${renderBlockList(node.content)}</div>`;
    case "extension":
    case "syncBlock": {
      const label = getAttrString(node, "text") ?? getAttrString(node, "extensionKey") ?? node.type;
      return `<div class="adf-extension">${escapeHtml(label)}</div>`;
    }
    default:
      return Array.isArray(node.content) ? renderBlockList(node.content) : renderInline(node);
  }
}

function renderBlockList(nodes: readonly AdfNode[] | undefined): string {
  if (!Array.isArray(nodes)) {
    return "";
  }
  return nodes
    .filter(isAdfNode)
    .map((child) => renderBlock(child))
    .join("");
}

/**
 * Convert an ADF v1 document to sanitized HTML with strict entity escaping and URL allowlisting.
 */
export function exportAdfToHtml(doc: AdfDocument): string {
  return renderBlockList(doc.content);
}
