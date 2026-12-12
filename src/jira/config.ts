import { existsSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { z } from "zod";

export type JiraSpecId = "platform" | "agile" | "jsm";

export type JiraAuthConfig =
  | { mode: "basic"; baseUrl: string; email: string; apiToken: string }
  | { mode: "oauth"; cloudId: string; accessToken: string }
  | { mode: "pat"; baseUrl: string; pat: string };

export interface JiraConfig {
  auth: JiraAuthConfig;
  specs: JiraSpecId[];
  readOnly: boolean;
  timeoutMs: number;
  maxRetries: number;
  version: string;
}

export type JiraConfigOverrides = Partial<{
  specs: JiraSpecId[];
  readOnly: boolean;
  version: string;
}>;

const DEFAULT_SPECS: readonly JiraSpecId[] = ["platform", "agile", "jsm"];
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_VERSION = "0.1.0";

const jiraSpecIdSchema = z.enum(["platform", "agile", "jsm"]);
const jiraSpecsArraySchema = z
  .array(jiraSpecIdSchema)
  .min(1, "At least one Jira spec must be selected");

const jiraBaseUrlSchema = z
  .string()
  .trim()
  .min(1, "JIRA_BASE_URL must not be empty")
  .superRefine((value, ctx) => {
    if (value.includes("?") || value.includes("#")) {
      ctx.addIssue({
        code: "custom",
        message: "JIRA_BASE_URL must not contain query parameters or hash fragments",
      });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      ctx.addIssue({
        code: "custom",
        message: "JIRA_BASE_URL must be a valid URL",
      });
      return;
    }

    if (parsed.username !== "" || parsed.password !== "") {
      ctx.addIssue({
        code: "custom",
        message: "JIRA_BASE_URL must not contain embedded credentials",
      });
      return;
    }

    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");

    if (!isHttps && !isLocalHttp) {
      ctx.addIssue({
        code: "custom",
        message:
          "JIRA_BASE_URL must use https:// (http:// is allowed only for localhost or 127.0.0.1)",
      });
    }
  })
  .transform((value) => {
    const parsed = new URL(value);
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${normalizedPath}`;
  });

const jiraCloudIdSchema = z
  .string()
  .trim()
  .min(1, "JIRA_CLOUD_ID must not be empty")
  .refine(
    (value) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) && !value.includes(".."),
    "JIRA_CLOUD_ID contains invalid characters",
  );

function nonNewlineSecretSchema(envName: string) {
  return z
    .string()
    .trim()
    .min(1, `${envName} must not be empty`)
    .refine((value) => !/[\r\n]/.test(value), `${envName} must not contain newline characters`);
}

const basicAuthSchema = z.object({
  mode: z.literal("basic"),
  baseUrl: jiraBaseUrlSchema,
  email: nonNewlineSecretSchema("JIRA_EMAIL"),
  apiToken: nonNewlineSecretSchema("JIRA_API_TOKEN"),
});

const oauthAuthSchema = z.object({
  mode: z.literal("oauth"),
  cloudId: jiraCloudIdSchema,
  accessToken: nonNewlineSecretSchema("JIRA_ACCESS_TOKEN"),
});

const patAuthSchema = z.object({
  mode: z.literal("pat"),
  baseUrl: jiraBaseUrlSchema,
  pat: nonNewlineSecretSchema("JIRA_PAT"),
});

const booleanEnvSchema = z.enum(["true", "false", "1", "0"]);

function nonEmptyEnv(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseAuthConfig(env: NodeJS.ProcessEnv): JiraAuthConfig {
  const baseUrl = nonEmptyEnv(env.JIRA_BASE_URL);
  const email = nonEmptyEnv(env.JIRA_EMAIL);
  const apiToken = nonEmptyEnv(env.JIRA_API_TOKEN);
  const cloudId = nonEmptyEnv(env.JIRA_CLOUD_ID);
  const accessToken = nonEmptyEnv(env.JIRA_ACCESS_TOKEN);
  const pat = nonEmptyEnv(env.JIRA_PAT);

  if (email !== undefined || apiToken !== undefined) {
    return basicAuthSchema.parse({ mode: "basic", baseUrl, email, apiToken });
  }

  if (cloudId !== undefined) {
    return oauthAuthSchema.parse({ mode: "oauth", cloudId, accessToken });
  }

  if (pat !== undefined) {
    return patAuthSchema.parse({ mode: "pat", baseUrl, pat });
  }

  if (accessToken !== undefined) {
    return patAuthSchema.parse({ mode: "pat", baseUrl, pat: accessToken });
  }

  throw new Error(
    "Missing Jira authentication configuration. Provide Basic (JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN), OAuth (JIRA_CLOUD_ID, JIRA_ACCESS_TOKEN), or PAT (JIRA_BASE_URL, JIRA_PAT).",
  );
}

function parseSpecs(
  rawSpecs: string | undefined,
  overrideSpecs: JiraSpecId[] | undefined,
): JiraSpecId[] {
  if (overrideSpecs !== undefined) {
    const validated = jiraSpecsArraySchema.parse(overrideSpecs);
    return [...new Set(validated)];
  }
  if (rawSpecs === undefined) {
    return [...DEFAULT_SPECS];
  }
  const parts = rawSpecs.split(",").map((part) => part.trim());
  const validated = jiraSpecsArraySchema.parse(parts);
  return [...new Set(validated)];
}

function parseReadOnly(
  rawReadOnly: string | undefined,
  overrideReadOnly: boolean | undefined,
): boolean {
  if (overrideReadOnly !== undefined) {
    return z.boolean().parse(overrideReadOnly);
  }
  if (rawReadOnly === undefined) {
    return false;
  }
  const normalized = booleanEnvSchema.parse(rawReadOnly.toLowerCase());
  return normalized === "true" || normalized === "1";
}

function parseIntegerOption(
  rawValue: string | undefined,
  envName: string,
  minValue: number,
  defaultValue: number,
): number {
  if (rawValue === undefined) {
    return defaultValue;
  }
  if (!/^-?\d+$/.test(rawValue)) {
    throw new Error(`${envName} must be an integer, received "${rawValue}"`);
  }
  return z.number().int().min(minValue).parse(Number(rawValue));
}

function parseVersion(overrideVersion: string | undefined): string {
  if (overrideVersion === undefined) {
    return DEFAULT_VERSION;
  }
  return z.string().trim().min(1, "Version override must not be empty").parse(overrideVersion);
}

/**
 * Loads environment variables from a `.env` file when it exists without throwing `ENOENT`.
 */
export function loadEnvIfPresent(envFilePath?: string): boolean {
  const candidate = envFilePath && envFilePath.trim().length > 0 ? envFilePath : ".env";
  const targetPath = resolve(process.cwd(), candidate);
  if (!existsSync(targetPath)) {
    return false;
  }
  process.loadEnvFile(targetPath);
  return true;
}

/**
 * Parses and validates Jira authentication, spec selection, read-only guard, and retry options.
 */
export function parseJiraConfig(
  env: NodeJS.ProcessEnv,
  overrides?: JiraConfigOverrides,
): JiraConfig {
  return {
    auth: parseAuthConfig(env),
    specs: parseSpecs(nonEmptyEnv(env.JIRA_SPECS), overrides?.specs),
    readOnly: parseReadOnly(nonEmptyEnv(env.JIRA_READ_ONLY), overrides?.readOnly),
    timeoutMs: parseIntegerOption(
      nonEmptyEnv(env.JIRA_TIMEOUT_MS),
      "JIRA_TIMEOUT_MS",
      1,
      DEFAULT_TIMEOUT_MS,
    ),
    maxRetries: parseIntegerOption(
      nonEmptyEnv(env.JIRA_MAX_RETRIES),
      "JIRA_MAX_RETRIES",
      0,
      DEFAULT_MAX_RETRIES,
    ),
    version: parseVersion(overrides?.version),
  };
}
