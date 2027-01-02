export interface RemovedJiraEndpoint {
  readonly method: string;
  readonly path: string;
  readonly replacement: string;
  readonly changeId: string;
}

/**
 * Jira Cloud REST endpoints that Atlassian has removed (HTTP 410 Gone).
 */
export const REMOVED_JIRA_ENDPOINTS: readonly RemovedJiraEndpoint[] = [
  {
    method: "GET",
    path: "/rest/api/3/search",
    replacement: "POST /rest/api/3/search/jql",
    changeId: "CHANGE-2046",
  },
  {
    method: "POST",
    path: "/rest/api/3/search",
    replacement: "POST /rest/api/3/search/jql",
    changeId: "CHANGE-2046",
  },
  {
    method: "POST",
    path: "/rest/api/3/expression/eval",
    replacement: "POST /rest/api/3/expression/evaluate",
    changeId: "CHANGE-2046",
  },
  {
    method: "GET",
    path: "/rest/api/3/issue/createmeta",
    replacement:
      "GET /rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes and GET /rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes/{issueTypeId}",
    changeId: "CHANGE-1304",
  },
];

const REMOVED_ENDPOINT_MAP: ReadonlyMap<string, RemovedJiraEndpoint> = new Map(
  REMOVED_JIRA_ENDPOINTS.map((entry) => [`${entry.method.toUpperCase()} ${entry.path}`, entry]),
);

function normalizeEndpointKey(method: string, normalizedPath: string): string {
  const collapsed = normalizedPath.replace(/\/+/g, "/");
  const cleanPath =
    collapsed.length > 1 && collapsed.endsWith("/") ? collapsed.slice(0, -1) : collapsed;
  return `${method.trim().toUpperCase()} ${cleanPath}`;
}

/**
 * Return the removed-endpoint metadata when method and path match a removed Jira endpoint.
 */
export function findRemovedJiraEndpoint(
  method: string,
  normalizedPath: string,
): RemovedJiraEndpoint | undefined {
  return REMOVED_ENDPOINT_MAP.get(normalizeEndpointKey(method, normalizedPath));
}

/**
 * Return true when method and path match a removed Jira endpoint.
 */
export function isRemovedJiraEndpoint(method: string, normalizedPath: string): boolean {
  return findRemovedJiraEndpoint(method, normalizedPath) !== undefined;
}

/**
 * Reject removed Jira Cloud endpoints before network I/O with explicit replacement guidance.
 */
export function assertEndpointNotDeprecated(method: string, normalizedPath: string): void {
  const entry = findRemovedJiraEndpoint(method, normalizedPath);
  if (!entry) {
    return;
  }
  throw new Error(
    `Deprecated Jira endpoint blocked: ${entry.method} ${entry.path} has been removed (${entry.changeId}). Use ${entry.replacement} instead.`,
  );
}
