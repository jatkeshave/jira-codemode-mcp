import { DynamicWorkerExecutor } from "@cloudflare/codemode";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import packageJson from "../package.json" with { type: "json" };
import jiraAgileSpec from "../specs/jira-agile-v3.min.json" with { type: "json" };
import jiraJsmSpec from "../specs/jira-jsm-v3.min.json" with { type: "json" };
import jiraPlatformSpec from "../specs/jira-platform-v3.min.json" with { type: "json" };
import { PACKAGE_NAME } from "./identity.js";
import { type JiraConfig, type JiraSpecId, parseJiraConfig } from "./jira/config.js";
import { createJiraMcpServer } from "./server/create-server.js";
import { mergeJiraSpecs, type OpenApiDocument } from "./spec/spec-compactor.js";

export interface WorkerEnv {
  LOADER: WorkerLoader;
  JIRA_BASE_URL?: string;
  JIRA_EMAIL?: string;
  JIRA_API_TOKEN?: string;
  JIRA_CLOUD_ID?: string;
  JIRA_ACCESS_TOKEN?: string;
  JIRA_PAT?: string;
  JIRA_SPECS?: string;
  JIRA_READ_ONLY?: string;
  JIRA_TIMEOUT_MS?: string;
  JIRA_MAX_RETRIES?: string;
}

const WORKER_SPEC_MAP: Record<JiraSpecId, OpenApiDocument> = {
  platform: jiraPlatformSpec as OpenApiDocument,
  agile: jiraAgileSpec as OpenApiDocument,
  jsm: jiraJsmSpec as OpenApiDocument,
};

function toProcessEnv(env: WorkerEnv): NodeJS.ProcessEnv {
  return {
    JIRA_BASE_URL: env.JIRA_BASE_URL,
    JIRA_EMAIL: env.JIRA_EMAIL,
    JIRA_API_TOKEN: env.JIRA_API_TOKEN,
    JIRA_CLOUD_ID: env.JIRA_CLOUD_ID,
    JIRA_ACCESS_TOKEN: env.JIRA_ACCESS_TOKEN,
    JIRA_PAT: env.JIRA_PAT,
    JIRA_SPECS: env.JIRA_SPECS,
    JIRA_READ_ONLY: env.JIRA_READ_ONLY,
    JIRA_TIMEOUT_MS: env.JIRA_TIMEOUT_MS,
    JIRA_MAX_RETRIES: env.JIRA_MAX_RETRIES,
  };
}

function resolveWorkerSpec(specs: readonly JiraSpecId[]): OpenApiDocument {
  return mergeJiraSpecs(specs.map((id) => WORKER_SPEC_MAP[id]));
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse(200, {
        ok: true,
        name: PACKAGE_NAME,
        version: packageJson.version,
        runtime: "cloudflare-workers",
      });
    }

    if (url.pathname !== "/mcp") {
      return jsonResponse(404, { error: "Not Found" });
    }

    let config: JiraConfig;
    try {
      config = parseJiraConfig(toProcessEnv(env), { version: packageJson.version });
    } catch (error: unknown) {
      return jsonResponse(500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    const executor = new DynamicWorkerExecutor({
      loader: env.LOADER,
      timeout: config.timeoutMs,
      globalOutbound: null,
    });
    const spec = resolveWorkerSpec(config.specs);
    const server = createJiraMcpServer(config, executor, undefined, spec);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    await server.connect(transport);
    const response = await transport.handleRequest(request as unknown as globalThis.Request);
    ctx.waitUntil(Promise.allSettled([transport.close(), server.close()]).then(() => undefined));
    return response as unknown as Response;
  },
};
