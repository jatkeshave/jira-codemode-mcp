import { PACKAGE_NAME } from "../identity.js";
import { resolveJiraOrigin } from "../jira/auth.js";
import { createJiraRequester, JiraApiError, type JiraRequester } from "../jira/client.js";
import type { JiraConfig, JiraSpecId } from "../jira/config.js";
import { loadJiraSpec } from "../spec/load-spec.js";
import { countSpecOperations } from "../spec/spec-compactor.js";

export interface DoctorSpecSummary {
  id: JiraSpecId;
  paths: number;
  endpoints: number;
}

export interface DoctorOptionalCheck {
  available: boolean;
  status?: number;
  detail: string;
}

export interface DoctorClientConfigSet {
  claudeDesktop: string;
  cursor: string;
  vscode: string;
  antigravity: string;
}

export interface DoctorClientSnippets {
  npx: DoctorClientConfigSet;
  pnx: DoctorClientConfigSet;
}

export interface DoctorReport {
  ok: boolean;
  packageName: string;
  version: string;
  authMode: JiraConfig["auth"]["mode"];
  origin: string;
  readOnly: boolean;
  user: {
    accountId?: string;
    displayName: string;
    emailAddress?: string;
    active?: boolean;
  };
  specs: DoctorSpecSummary[];
  totalPaths: number;
  totalEndpoints: number;
  checks: {
    platform: { ok: true; endpoint: "/rest/api/3/myself" };
    agile?: DoctorOptionalCheck;
    jsm?: DoctorOptionalCheck;
  };
  snippets: DoctorClientSnippets;
}

interface MyselfPayload {
  accountId?: unknown;
  displayName?: unknown;
  emailAddress?: unknown;
  active?: unknown;
}

function buildSnippetEnv(
  config: Pick<JiraConfig, "auth" | "specs" | "readOnly">,
): Record<string, string> {
  const env: Record<string, string> = {};

  switch (config.auth.mode) {
    case "basic":
      env.JIRA_BASE_URL = config.auth.baseUrl;
      env.JIRA_EMAIL = config.auth.email;
      env.JIRA_API_TOKEN = "<your-atlassian-api-token>";
      break;
    case "oauth":
      env.JIRA_CLOUD_ID = config.auth.cloudId;
      env.JIRA_ACCESS_TOKEN = "<your-oauth-access-token>";
      break;
    case "pat":
      env.JIRA_BASE_URL = config.auth.baseUrl;
      env.JIRA_PAT = "<your-jira-pat>";
      break;
  }

  env.JIRA_SPECS = config.specs.join(",");
  env.JIRA_READ_ONLY = String(config.readOnly);
  return env;
}

function buildRunnerArgs(
  runner: "npx" | "pnx",
  config: Pick<JiraConfig, "specs" | "readOnly">,
): string[] {
  const args = runner === "npx" ? ["-y", PACKAGE_NAME] : [PACKAGE_NAME];
  const specsValue = config.specs.join(",");
  if (specsValue !== "platform,agile,jsm") {
    args.push("--specs", specsValue);
  }
  if (config.readOnly) {
    args.push("--read-only");
  }
  return args;
}

function buildClientSet(
  runner: "npx" | "pnx",
  config: Pick<JiraConfig, "auth" | "specs" | "readOnly">,
): DoctorClientConfigSet {
  const command = runner;
  const args = buildRunnerArgs(runner, config);
  const env = buildSnippetEnv(config);

  const mcpServersJson = JSON.stringify(
    {
      mcpServers: {
        jira: {
          command,
          args,
          env,
        },
      },
    },
    null,
    2,
  );

  const vscodeJson = JSON.stringify(
    {
      servers: {
        jira: {
          type: "stdio",
          command,
          args,
          env,
        },
      },
    },
    null,
    2,
  );

  return {
    claudeDesktop: mcpServersJson,
    cursor: mcpServersJson,
    vscode: vscodeJson,
    antigravity: mcpServersJson,
  };
}

/**
 * Build ready-to-copy JSON snippets for `npx` and `pnx` MCP clients without leaking secrets.
 */
export function buildClientConfigSnippets(
  config: Pick<JiraConfig, "auth" | "specs" | "readOnly">,
): DoctorClientSnippets {
  return {
    npx: buildClientSet("npx", config),
    pnx: buildClientSet("pnx", config),
  };
}

function collectSpecSummaries(specs: readonly JiraSpecId[]): DoctorSpecSummary[] {
  return specs.map((id) => {
    const doc = loadJiraSpec([id]);
    return {
      id,
      paths: Object.keys(doc.paths).length,
      endpoints: countSpecOperations(doc),
    };
  });
}

async function probeOptionalEndpoint(
  request: JiraRequester,
  path: string,
  query?: Record<string, string | number | boolean>,
): Promise<DoctorOptionalCheck> {
  try {
    await request({ method: "GET", path, query });
    return {
      available: true,
      status: 200,
      detail: `${path} reachable`,
    };
  } catch (error: unknown) {
    if (error instanceof JiraApiError) {
      return {
        available: false,
        status: error.status,
        detail: `${path} unavailable (HTTP ${error.status})`,
      };
    }
    const message = error instanceof Error ? error.message : String(error);
    return {
      available: false,
      detail: `${path} unavailable (${message})`,
    };
  }
}

function parseMyself(payload: unknown): DoctorReport["user"] {
  if (!payload || typeof payload !== "object") {
    throw new Error("Unexpected response from GET /rest/api/3/myself");
  }
  const record = payload as MyselfPayload;
  const displayName =
    typeof record.displayName === "string" && record.displayName.length > 0
      ? record.displayName
      : "Unknown User";

  return {
    accountId: typeof record.accountId === "string" ? record.accountId : undefined,
    displayName,
    emailAddress: typeof record.emailAddress === "string" ? record.emailAddress : undefined,
    active: typeof record.active === "boolean" ? record.active : undefined,
  };
}

/**
 * Validate Jira Cloud connectivity, report spec/endpoint counts, and generate MCP client snippets.
 */
export async function runDoctor(
  config: JiraConfig,
  fetchImpl?: typeof fetch,
): Promise<DoctorReport> {
  const request = createJiraRequester(config, fetchImpl);
  const myself = await request({ method: "GET", path: "/rest/api/3/myself" });
  const user = parseMyself(myself);

  const checks: DoctorReport["checks"] = {
    platform: { ok: true, endpoint: "/rest/api/3/myself" },
  };

  if (config.specs.includes("agile")) {
    checks.agile = await probeOptionalEndpoint(request, "/rest/agile/1.0/board", { maxResults: 1 });
  }
  if (config.specs.includes("jsm")) {
    checks.jsm = await probeOptionalEndpoint(request, "/rest/servicedeskapi/info");
  }

  const specs = collectSpecSummaries(config.specs);
  const totalPaths = specs.reduce((sum, item) => sum + item.paths, 0);
  const totalEndpoints = specs.reduce((sum, item) => sum + item.endpoints, 0);

  return {
    ok: true,
    packageName: PACKAGE_NAME,
    version: config.version,
    authMode: config.auth.mode,
    origin: resolveJiraOrigin(config.auth).href.replace(/\/+$/, ""),
    readOnly: config.readOnly,
    user,
    specs,
    totalPaths,
    totalEndpoints,
    checks,
    snippets: buildClientConfigSnippets(config),
  };
}

function formatOptionalCheckLine(label: string, check: DoctorOptionalCheck | undefined): string {
  if (!check) {
    return `- ${label}: skipped (spec disabled)`;
  }
  const statusLabel = check.available ? "OK" : "NOT AVAILABLE";
  return `- ${label}: ${statusLabel} (${check.detail})`;
}

/**
 * Render a human-readable diagnostic report and ready-to-copy MCP client configs.
 */
export function formatDoctorReport(report: DoctorReport): string {
  const specSummary = report.specs
    .map((spec) => `${spec.id} (${spec.endpoints} endpoints / ${spec.paths} paths)`)
    .join(", ");

  const lines = [
    "Jira Code Mode MCP Doctor",
    "=========================",
    `Status:      OK`,
    `Package:     ${report.packageName}@${report.version}`,
    `Origin:      ${report.origin}`,
    `Auth Mode:   ${report.authMode}`,
    `Mode:        ${report.readOnly ? "read-only (writes blocked; JQL POST allowed)" : "read-write"}`,
    `User:        ${report.user.displayName} <${report.user.emailAddress ?? "email hidden"}>`,
    `Account ID:  ${report.user.accountId ?? "unknown"}`,
    `Specs:       ${specSummary}`,
    `Total:       ${report.totalEndpoints} endpoints across ${report.totalPaths} paths`,
    "",
    "Endpoint Probes:",
    `- Platform (/rest/api/3/myself): OK`,
    formatOptionalCheckLine("Agile (/rest/agile/1.0/board?maxResults=1)", report.checks.agile),
    formatOptionalCheckLine("JSM (/rest/servicedeskapi/info)", report.checks.jsm),
    "",
    "--- Claude Desktop / Cursor / Antigravity (npx) ---",
    report.snippets.npx.claudeDesktop,
    "",
    "--- VS Code .vscode/mcp.json (npx) ---",
    report.snippets.npx.vscode,
    "",
    "--- Claude Desktop / Cursor / Antigravity (pnx) ---",
    report.snippets.pnx.claudeDesktop,
    "",
    "--- VS Code .vscode/mcp.json (pnx) ---",
    report.snippets.pnx.vscode,
  ];

  return lines.join("\n");
}
