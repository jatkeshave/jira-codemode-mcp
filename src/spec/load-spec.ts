import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type JiraSpecId, mergeJiraSpecs, type OpenApiDocument } from "./spec-compactor.js";

const SPEC_FILE_MAP: Record<JiraSpecId, string> = {
  platform: "jira-platform-v3.min.json",
  agile: "jira-agile-v3.min.json",
  jsm: "jira-jsm-v3.min.json",
};

export const DEFAULT_ENABLED_SPECS: readonly JiraSpecId[] = ["platform", "agile", "jsm"];

/**
 * Resolve the bundled Jira specs directory across built dist/ and dev/test src/ layouts.
 */
export function resolveSpecsDir(): string {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(moduleDir, "specs"),
    resolve(moduleDir, "../specs"),
    resolve(moduleDir, "../../specs"),
    resolve(process.cwd(), "specs"),
  ];

  for (const dir of candidates) {
    if (
      existsSync(resolve(dir, "manifest.json")) ||
      existsSync(resolve(dir, SPEC_FILE_MAP.platform))
    ) {
      return dir;
    }
  }

  throw new Error(
    `Unable to locate Jira OpenAPI specs directory. Searched: ${candidates.join(", ")}`,
  );
}

/**
 * Load and merge the enabled Jira OpenAPI 3.x specs from disk.
 */
export function loadJiraSpec(
  enabledSpecs: readonly JiraSpecId[] = DEFAULT_ENABLED_SPECS,
): OpenApiDocument {
  const uniqueIds: JiraSpecId[] = [];
  for (const specId of enabledSpecs) {
    if (!Object.hasOwn(SPEC_FILE_MAP, specId)) {
      throw new Error(`Unknown Jira spec ID "${String(specId)}". Valid IDs: platform, agile, jsm`);
    }
    if (!uniqueIds.includes(specId)) {
      uniqueIds.push(specId);
    }
  }

  const specsDir = resolveSpecsDir();
  const docs = uniqueIds.map((specId) => {
    const filePath = resolve(specsDir, SPEC_FILE_MAP[specId]);
    if (!existsSync(filePath)) {
      throw new Error(`Missing compacted spec file for "${specId}" at ${filePath}`);
    }
    return JSON.parse(readFileSync(filePath, "utf8")) as OpenApiDocument;
  });

  return mergeJiraSpecs(docs);
}
