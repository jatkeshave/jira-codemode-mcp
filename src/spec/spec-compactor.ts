import { isRemovedJiraEndpoint } from "../jira/deprecated-endpoints.js";

export type JiraSpecId = "platform" | "agile" | "jsm";

export type OpenApiDocument = Record<string, unknown> & {
  openapi: string;
  paths: Record<string, unknown>;
  components?: {
    schemas?: Record<string, unknown>;
    [key: string]: unknown;
  };
};

export interface CompactSpecOptions {
  specId: JiraSpecId;
  schemaPrefix: "" | "Agile_" | "Jsm_";
  tagPrefix: "[Platform]" | "[Agile]" | "[JSM]";
}

export const HTTP_METHODS = new Set([
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
]);

const MAX_DESCRIPTION_LENGTH = 400;
const LOCAL_COMPONENT_REF_RE = /^#\/components\/([^/]+)\/([^/]+)(\/.*)?$/;

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Truncate prose descriptions cleanly at a word boundary without exceeding maxLength.
 */
export function truncateDescription(text: string, maxLength = MAX_DESCRIPTION_LENGTH): string {
  if (text.length <= maxLength) {
    return text;
  }

  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }

  const suffix = "...";
  const limit = Math.max(1, maxLength - suffix.length);
  const minBoundary = Math.floor(limit * 0.25);

  let breakIndex = -1;
  for (let i = Math.min(limit, trimmed.length - 1); i >= minBoundary; i -= 1) {
    const ch = trimmed[i];
    if (ch !== undefined && /\s/.test(ch)) {
      breakIndex = i;
      break;
    }
  }

  const cutoff = breakIndex > 0 ? breakIndex : limit;
  const head = trimmed.slice(0, cutoff).trimEnd();
  const safeHead = head.length > 0 ? head : trimmed.slice(0, limit);
  return `${safeHead}${suffix}`;
}

function shouldStripKey(key: string, parentKey?: string): boolean {
  if (key.startsWith("x-atlassian-") || key === "x-experimental") {
    return true;
  }
  // Preserve schema properties literally named "webhooks" (e.g., /rest/api/3/webhook payloads).
  return key === "webhooks" && parentKey !== "properties";
}

function rewriteComponentRef(ref: string, schemaPrefix: string): string {
  if (schemaPrefix.length === 0) {
    return ref;
  }

  const match = LOCAL_COMPONENT_REF_RE.exec(ref);
  if (!match) {
    return ref;
  }

  const section = match[1];
  const componentName = match[2];
  const subPath = match[3] ?? "";
  if (!section || !componentName) {
    return ref;
  }

  return `#/components/${section}/${schemaPrefix}${componentName}${subPath}`;
}

function transformNode(value: unknown, schemaPrefix: string, parentKey?: string): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => transformNode(item, schemaPrefix));
  }
  if (!isPlainRecord(value)) {
    return value;
  }

  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (shouldStripKey(key, parentKey)) {
      continue;
    }
    if (key === "description" && typeof child === "string") {
      out[key] = truncateDescription(child);
      continue;
    }
    if (key === "$ref" && typeof child === "string") {
      out[key] = rewriteComponentRef(child, schemaPrefix);
      continue;
    }
    out[key] = transformNode(child, schemaPrefix, key);
  }
  return out;
}

function prefixTag(tag: string, tagPrefix: CompactSpecOptions["tagPrefix"]): string {
  const trimmed = tag.trim();
  if (trimmed.length === 0) {
    return tagPrefix;
  }
  if (trimmed === tagPrefix || trimmed.startsWith(`${tagPrefix} `)) {
    return trimmed;
  }
  return `${tagPrefix} ${trimmed}`;
}

function extractServerBasePath(doc: Record<string, unknown>): string {
  const servers = doc.servers;
  if (!Array.isArray(servers) || servers.length === 0) {
    return "";
  }
  const firstServer = servers[0];
  if (!isPlainRecord(firstServer) || typeof firstServer.url !== "string") {
    return "";
  }

  const rawUrl = firstServer.url.trim();
  if (rawUrl.length === 0 || rawUrl === "/") {
    return "";
  }

  try {
    const parsed = new URL(rawUrl.replace(/\{[^}]+\}/g, "placeholder"));
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return pathname === "/" ? "" : pathname;
  } catch {
    if (rawUrl.startsWith("/")) {
      const normalized = rawUrl.replace(/\/+$/, "");
      return normalized === "/" ? "" : normalized;
    }
    return "";
  }
}

function normalizeEndpointPath(pathKey: string, serverBasePath: string): string {
  const normalizedPath = pathKey.startsWith("/") ? pathKey : `/${pathKey}`;
  if (serverBasePath.length === 0) {
    return normalizedPath;
  }
  if (normalizedPath === serverBasePath || normalizedPath.startsWith(`${serverBasePath}/`)) {
    return normalizedPath;
  }
  if (normalizedPath.startsWith("/rest/")) {
    return normalizedPath;
  }
  return `${serverBasePath}${normalizedPath}`;
}

function prefixSecurityRequirements(
  security: unknown,
  schemaPrefix: string,
): unknown[] | undefined {
  if (!Array.isArray(security)) {
    return undefined;
  }
  if (schemaPrefix.length === 0) {
    return security;
  }

  return security.map((entry) => {
    if (!isPlainRecord(entry)) {
      return entry;
    }
    const prefixed: Record<string, unknown> = {};
    for (const [schemeName, scopes] of Object.entries(entry)) {
      prefixed[`${schemaPrefix}${schemeName}`] = scopes;
    }
    return prefixed;
  });
}

function stripRemovedPathOperations(
  pathKey: string,
  pathItem: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const filtered: Record<string, unknown> = {};
  let operationCount = 0;

  for (const [key, value] of Object.entries(pathItem)) {
    if (HTTP_METHODS.has(key.toLowerCase())) {
      if (isRemovedJiraEndpoint(key, pathKey)) {
        continue;
      }
      operationCount += 1;
    }
    filtered[key] = value;
  }

  return operationCount > 0 ? filtered : undefined;
}

function namespacePaths(
  rawPaths: Record<string, unknown>,
  serverBasePath: string,
  opts: CompactSpecOptions,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [rawPathKey, rawPathItem] of Object.entries(rawPaths)) {
    const pathKey = normalizeEndpointPath(rawPathKey, serverBasePath);
    if (!isPlainRecord(rawPathItem)) {
      result[pathKey] = rawPathItem;
      continue;
    }

    const updatedPathItem: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rawPathItem)) {
      if (!HTTP_METHODS.has(key.toLowerCase()) || !isPlainRecord(value)) {
        updatedPathItem[key] = value;
        continue;
      }

      if (isRemovedJiraEndpoint(key, pathKey)) {
        continue;
      }

      const rawTags = Array.isArray(value.tags)
        ? value.tags.filter((tag): tag is string => typeof tag === "string")
        : [];
      const nextTags =
        rawTags.length > 0
          ? rawTags.map((tag) => prefixTag(tag, opts.tagPrefix))
          : [opts.tagPrefix];

      const nextOp: Record<string, unknown> = {
        ...value,
        tags: nextTags,
      };
      const prefixedSecurity = prefixSecurityRequirements(value.security, opts.schemaPrefix);
      if (prefixedSecurity !== undefined) {
        nextOp.security = prefixedSecurity;
      }
      updatedPathItem[key] = nextOp;
    }

    const filtered = stripRemovedPathOperations(pathKey, updatedPathItem);
    if (filtered !== undefined) {
      result[pathKey] = filtered;
    }
  }

  return result;
}

function namespaceComponents(
  rawComponents: Record<string, unknown>,
  schemaPrefix: string,
): Record<string, unknown> {
  if (schemaPrefix.length === 0) {
    return rawComponents;
  }

  const nextComponents: Record<string, unknown> = {};
  for (const [section, sectionValue] of Object.entries(rawComponents)) {
    if (!isPlainRecord(sectionValue)) {
      nextComponents[section] = sectionValue;
      continue;
    }

    const prefixedSection: Record<string, unknown> = {};
    for (const [componentName, componentSchema] of Object.entries(sectionValue)) {
      prefixedSection[`${schemaPrefix}${componentName}`] = componentSchema;
    }
    nextComponents[section] = prefixedSection;
  }

  return nextComponents;
}

function namespaceTopLevelTags(
  rawTags: unknown,
  tagPrefix: CompactSpecOptions["tagPrefix"],
): unknown[] | undefined {
  if (!Array.isArray(rawTags)) {
    return undefined;
  }

  return rawTags.map((tagEntry) => {
    if (!isPlainRecord(tagEntry) || typeof tagEntry.name !== "string") {
      return tagEntry;
    }
    return {
      ...tagEntry,
      name: prefixTag(tagEntry.name, tagPrefix),
    };
  });
}

/**
 * Compact an OpenAPI 3.x document and namespace its tags, component definitions, and local $refs.
 * Local $refs are preserved unexpanded so lazy resolvers handle circular schemas safely.
 */
export function compactAndNamespaceSpec(
  raw: OpenApiDocument,
  opts: CompactSpecOptions,
): OpenApiDocument {
  const transformed = transformNode(raw, opts.schemaPrefix);
  if (!isPlainRecord(transformed)) {
    throw new TypeError(`Invalid OpenAPI document for spec "${opts.specId}"`);
  }

  const serverBasePath = extractServerBasePath(transformed);
  const rawPaths = isPlainRecord(transformed.paths) ? transformed.paths : {};
  const nextPaths = namespacePaths(rawPaths, serverBasePath, opts);

  const result: Record<string, unknown> = {
    ...transformed,
    openapi: typeof transformed.openapi === "string" ? transformed.openapi : "3.0.1",
    paths: nextPaths,
  };

  const nextTags = namespaceTopLevelTags(transformed.tags, opts.tagPrefix);
  if (nextTags !== undefined) {
    result.tags = nextTags;
  }

  const nextSecurity = prefixSecurityRequirements(transformed.security, opts.schemaPrefix);
  if (nextSecurity !== undefined) {
    result.security = nextSecurity;
  }

  if (isPlainRecord(transformed.components)) {
    result.components = namespaceComponents(transformed.components, opts.schemaPrefix);
  }

  return result as OpenApiDocument;
}

function mergeServers(specs: readonly OpenApiDocument[]): Record<string, unknown>[] {
  const seenUrls = new Set<string>();
  const servers: Record<string, unknown>[] = [];

  for (const spec of specs) {
    if (!Array.isArray(spec.servers)) {
      continue;
    }
    for (const server of spec.servers) {
      if (!isPlainRecord(server) || typeof server.url !== "string") {
        continue;
      }
      if (!seenUrls.has(server.url)) {
        seenUrls.add(server.url);
        servers.push(server);
      }
    }
  }

  return servers;
}

function mergeTags(specs: readonly OpenApiDocument[]): Record<string, unknown>[] {
  const seenNames = new Set<string>();
  const tags: Record<string, unknown>[] = [];

  for (const spec of specs) {
    if (!Array.isArray(spec.tags)) {
      continue;
    }
    for (const tag of spec.tags) {
      if (!isPlainRecord(tag) || typeof tag.name !== "string") {
        continue;
      }
      if (!seenNames.has(tag.name)) {
        seenNames.add(tag.name);
        tags.push(tag);
      }
    }
  }

  return tags;
}

function mergePaths(specs: readonly OpenApiDocument[]): Record<string, unknown> {
  const mergedPaths: Record<string, unknown> = {};

  for (const spec of specs) {
    if (!isPlainRecord(spec.paths)) {
      continue;
    }
    for (const [pathKey, pathItem] of Object.entries(spec.paths)) {
      if (!isPlainRecord(pathItem)) {
        mergedPaths[pathKey] = pathItem;
        continue;
      }
      const cleaned = stripRemovedPathOperations(pathKey, pathItem);
      if (cleaned === undefined) {
        continue;
      }
      const existing = Object.hasOwn(mergedPaths, pathKey) ? mergedPaths[pathKey] : undefined;
      if (isPlainRecord(existing)) {
        mergedPaths[pathKey] = { ...existing, ...cleaned };
        continue;
      }
      mergedPaths[pathKey] = cleaned;
    }
  }

  return mergedPaths;
}

function mergeComponents(specs: readonly OpenApiDocument[]): Record<string, unknown> {
  const mergedComponents: Record<string, unknown> = {
    schemas: {},
  };

  for (const spec of specs) {
    if (!isPlainRecord(spec.components)) {
      continue;
    }
    for (const [section, sectionValue] of Object.entries(spec.components)) {
      if (!isPlainRecord(sectionValue)) {
        continue;
      }
      const existingSection = Object.hasOwn(mergedComponents, section)
        ? mergedComponents[section]
        : undefined;
      mergedComponents[section] = isPlainRecord(existingSection)
        ? { ...existingSection, ...sectionValue }
        : { ...sectionValue };
    }
  }

  return mergedComponents;
}

function buildMergedInfo(specs: readonly OpenApiDocument[]): Record<string, unknown> {
  const titles: string[] = [];
  let version = "1.0.0";

  for (const spec of specs) {
    if (!isPlainRecord(spec.info)) {
      continue;
    }
    if (typeof spec.info.title === "string" && spec.info.title.length > 0) {
      titles.push(spec.info.title);
    }
    if (
      version === "1.0.0" &&
      typeof spec.info.version === "string" &&
      spec.info.version.length > 0
    ) {
      version = spec.info.version;
    }
  }

  return {
    title: titles.length > 0 ? titles.join(" + ") : "Jira Cloud OpenAPI 3.0",
    version,
  };
}

/**
 * Merge multiple compacted & namespaced Jira OpenAPI 3.x documents into one document.
 */
export function mergeJiraSpecs(specs: OpenApiDocument[]): OpenApiDocument {
  if (specs.length === 0) {
    return {
      openapi: "3.0.1",
      info: {
        title: "Jira Cloud OpenAPI 3.0",
        version: "1.0.0",
      },
      paths: {},
      components: {
        schemas: {},
      },
    };
  }

  const firstSpec = specs[0];
  const merged: Record<string, unknown> = {
    openapi: firstSpec && typeof firstSpec.openapi === "string" ? firstSpec.openapi : "3.0.1",
    info: buildMergedInfo(specs),
    paths: mergePaths(specs),
    components: mergeComponents(specs),
  };

  const servers = mergeServers(specs);
  if (servers.length > 0) {
    merged.servers = servers;
  }

  const tags = mergeTags(specs);
  if (tags.length > 0) {
    merged.tags = tags;
  }

  return merged as OpenApiDocument;
}

/**
 * Count total HTTP operations defined across all paths in an OpenAPI document.
 */
export function countSpecOperations(doc: OpenApiDocument): number {
  let count = 0;
  for (const pathItem of Object.values(doc.paths)) {
    if (!isPlainRecord(pathItem)) {
      continue;
    }
    for (const method of Object.keys(pathItem)) {
      if (HTTP_METHODS.has(method.toLowerCase())) {
        count += 1;
      }
    }
  }
  return count;
}
