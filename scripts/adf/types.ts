export type AdfMark = {
  type: string;
  attrs?: Record<string, unknown>;
};

export interface AdfNode {
  type: string;
  version?: number;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: AdfMark[];
  content?: AdfNode[];
}

export interface AdfDocument extends AdfNode {
  version: 1;
  type: "doc";
  content: AdfNode[];
}

export type AdfDiagnosticSeverity = "error" | "warning";

export interface AdfDiagnostic {
  severity: AdfDiagnosticSeverity;
  code: string;
  path: string;
  message: string;
  hint?: string;
}

export interface AdfValidationResult {
  valid: boolean;
  errors: AdfDiagnostic[];
  warnings: AdfDiagnostic[];
}

export type AdfExportFormat = "text" | "markdown" | "html";

const SAFE_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const SAFE_MEDIA_PROTOCOLS = new Set(["http:", "https:"]);

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAdfNode(value: unknown): value is AdfNode {
  return isPlainRecord(value) && typeof value.type === "string";
}

export function getAttrString(node: AdfNode, key: string): string | undefined {
  if (!isPlainRecord(node.attrs) || !Object.hasOwn(node.attrs, key)) {
    return undefined;
  }
  const value = node.attrs[key];
  return typeof value === "string" ? value : undefined;
}

export function getAttrNumber(node: AdfNode, key: string): number | undefined {
  if (!isPlainRecord(node.attrs) || !Object.hasOwn(node.attrs, key)) {
    return undefined;
  }
  const value = node.attrs[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function formatAdfTimestamp(raw: unknown): string {
  if (typeof raw === "string" && /^\d+$/.test(raw)) {
    const ms = Number(raw);
    if (Number.isFinite(ms)) {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
  return typeof raw === "string" || typeof raw === "number" ? String(raw) : "";
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function sanitizeSafeUrl(
  raw: unknown,
  allowedProtocols: ReadonlySet<string> = SAFE_LINK_PROTOCOLS,
): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || hasControlCharacter(trimmed)) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    return allowedProtocols.has(parsed.protocol) ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

export function sanitizeMediaUrl(raw: unknown): string | undefined {
  return sanitizeSafeUrl(raw, SAFE_MEDIA_PROTOCOLS);
}

export function extractRawNodeText(node: AdfNode): string {
  if (typeof node.text === "string") {
    return node.text;
  }
  if (!Array.isArray(node.content)) {
    return "";
  }
  return node.content.map((child) => (isAdfNode(child) ? extractRawNodeText(child) : "")).join("");
}
