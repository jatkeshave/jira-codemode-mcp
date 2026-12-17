import { type OutputUnit, type Schema, Validator } from "@cfworker/json-schema";
import { collectAdfAstDiagnostics } from "./diagnostics.js";
import schemaJson from "./schema/adf-v1-full.min.json" with { type: "json" };
import type { AdfDiagnostic, AdfValidationResult } from "./types.js";

const WRAPPER_KEYWORDS = new Set(["$ref", "anyOf", "allOf", "properties", "items"]);

function buildNormalizedSchema(): Schema {
  const { $schema: _draftSchema, ...rest } = schemaJson as Schema;
  return rest;
}

const validator = new Validator(buildNormalizedSchema(), "4");

function collectRejectedVariantPrefixes(rawErrors: readonly OutputUnit[]): string[] {
  const prefixes = new Set<string>();
  for (const err of rawErrors) {
    if (err.keyword === "enum" && err.instanceLocation.endsWith("/type")) {
      const directPrefix = err.keywordLocation.replace(/\/properties\/type\/enum$/, "");
      prefixes.add(directPrefix);
      const allOfIdx = directPrefix.lastIndexOf("/allOf/");
      if (allOfIdx !== -1) {
        prefixes.add(directPrefix.slice(0, allOfIdx));
      }
    }
  }
  return [...prefixes];
}

function isUnderRejectedPrefix(keywordLocation: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => keywordLocation.startsWith(prefix));
}

function isCoveredByAstError(
  instanceLocation: string,
  astErrors: readonly AdfDiagnostic[],
): boolean {
  return astErrors.some(
    (err) =>
      instanceLocation === err.path ||
      err.path.startsWith(`${instanceLocation}/`) ||
      instanceLocation.startsWith(`${err.path}/`),
  );
}

function toSchemaDiagnostics(
  rawErrors: readonly OutputUnit[],
  astErrors: readonly AdfDiagnostic[],
): AdfDiagnostic[] {
  const rejectedPrefixes = collectRejectedVariantPrefixes(rawErrors);
  const seen = new Set<string>();
  const diagnostics: AdfDiagnostic[] = [];

  for (const err of rawErrors) {
    if (WRAPPER_KEYWORDS.has(err.keyword)) {
      continue;
    }
    if (isUnderRejectedPrefix(err.keywordLocation, rejectedPrefixes)) {
      continue;
    }
    if (isCoveredByAstError(err.instanceLocation, astErrors)) {
      continue;
    }
    const dedupKey = `${err.instanceLocation}|${err.keyword}|${err.error}`;
    if (seen.has(dedupKey)) {
      continue;
    }
    seen.add(dedupKey);
    diagnostics.push({
      severity: "error",
      code: `schema:${err.keyword}`,
      path: err.instanceLocation,
      message: err.error,
    });
  }

  if (diagnostics.length === 0 && astErrors.length === 0 && rawErrors.length > 0) {
    const fallback = rawErrors.find((err) => err.keyword === "anyOf") ?? rawErrors[0];
    if (fallback) {
      diagnostics.push({
        severity: "error",
        code: `schema:${fallback.keyword}`,
        path: fallback.instanceLocation,
        message: fallback.error,
      });
    }
  }

  return diagnostics;
}

/**
 * Validate an unknown value against the official ADF v1 JSON Schema and Jira Cloud AST rules.
 */
export function validateAdfDocument(doc: unknown): AdfValidationResult {
  const schemaResult = validator.validate(doc);
  const astDiagnostics = collectAdfAstDiagnostics(doc);
  const astErrors = astDiagnostics.filter((item) => item.severity === "error");
  const warnings = astDiagnostics.filter((item) => item.severity === "warning");

  const errors: AdfDiagnostic[] = [...astErrors];
  if (!schemaResult.valid) {
    errors.push(...toSchemaDiagnostics(schemaResult.errors, astErrors));
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
