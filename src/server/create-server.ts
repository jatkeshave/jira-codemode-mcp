import type { Executor } from "@cloudflare/codemode";
import { openApiMcpServer } from "@cloudflare/codemode/mcp";
import { PACKAGE_NAME } from "../identity.js";
import { createJiraRequester } from "../jira/client.js";
import type { JiraConfig } from "../jira/config.js";
import { loadJiraSpec } from "../spec/load-spec.js";
import type { OpenApiDocument } from "../spec/spec-compactor.js";
import { JIRA_CODEMODE_INSTRUCTIONS } from "./instructions.js";

/**
 * Create the Jira Cloud Code Mode MCP server exposing `search` and `execute` tools.
 */
export function createJiraMcpServer(
  config: JiraConfig,
  executor: Executor,
  fetchImpl?: typeof fetch,
  specOverride?: OpenApiDocument,
): ReturnType<typeof openApiMcpServer> {
  const spec = specOverride ?? loadJiraSpec(config.specs);
  const request = createJiraRequester(config, fetchImpl);

  return openApiMcpServer({
    spec,
    executor,
    name: PACKAGE_NAME,
    version: config.version,
    description: JIRA_CODEMODE_INSTRUCTIONS,
    request: async (options) => request(options),
  });
}
