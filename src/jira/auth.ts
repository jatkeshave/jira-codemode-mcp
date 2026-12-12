import type { JiraAuthConfig } from "./config.js";

export type { JiraAuthConfig } from "./config.js";

function encodeBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/**
 * Builds HTTP `Authorization` headers for Basic, OAuth 2.0 3LO, or PAT authentication.
 */
export function buildAuthHeaders(auth: JiraAuthConfig): Record<string, string> {
  switch (auth.mode) {
    case "basic": {
      const encoded = encodeBase64Utf8(`${auth.email}:${auth.apiToken}`);
      return { Authorization: `Basic ${encoded}` };
    }
    case "oauth": {
      return { Authorization: `Bearer ${auth.accessToken}` };
    }
    case "pat": {
      return { Authorization: `Bearer ${auth.pat}` };
    }
  }
}

/**
 * Resolves the locked Jira base URL origin for the configured authentication mode.
 */
export function resolveJiraOrigin(auth: JiraAuthConfig): URL {
  if (auth.mode === "oauth") {
    const cloudId = auth.cloudId.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(cloudId) || cloudId.includes("..")) {
      throw new Error("Invalid JIRA_CLOUD_ID for Jira OAuth origin");
    }
    return new URL(`https://api.atlassian.com/ex/jira/${encodeURIComponent(cloudId)}`);
  }

  return new URL(auth.baseUrl);
}
