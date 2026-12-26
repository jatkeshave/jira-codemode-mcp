import { describe, expect, it, vi } from "vitest";
import {
  createJiraRequester,
  JiraApiError,
  SAFE_READ_ONLY_POST_PATHS,
} from "../../src/jira/client.js";
import type { JiraConfig } from "../../src/jira/config.js";
import {
  isRemovedJiraEndpoint,
  REMOVED_JIRA_ENDPOINTS,
} from "../../src/jira/deprecated-endpoints.js";
import { loadJiraSpec } from "../../src/spec/load-spec.js";

function createTestConfig(overrides: Partial<JiraConfig> = {}): JiraConfig {
  return {
    auth: {
      mode: "basic",
      baseUrl: "https://acme.atlassian.net",
      email: "bot@acme.com",
      apiToken: "api-token",
    },
    specs: ["platform", "agile", "jsm"],
    readOnly: false,
    timeoutMs: 5_000,
    maxRetries: 2,
    version: "0.1.0",
    ...overrides,
  };
}

describe("createJiraRequester", () => {
  it("when path is an absolute external URL or contains '..' traversal, rejects with SSRF guard error before calling fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const request = createJiraRequester(createTestConfig(), fetchMock);

    await expect(request({ method: "GET", path: "https://evil.com/steal" })).rejects.toThrow(
      /ssrf|origin|path/i,
    );
    await expect(
      request({ method: "GET", path: "http://169.254.169.254/latest/meta-data" }),
    ).rejects.toThrow(/ssrf|origin|path/i);
    await expect(request({ method: "GET", path: "//evil.com/x" })).rejects.toThrow(
      /ssrf|origin|path/i,
    );
    await expect(request({ method: "GET", path: "/\\evil.com/x" })).rejects.toThrow(
      /ssrf|origin|path/i,
    );
    await expect(request({ method: "GET", path: "/rest/api/3/../../secret" })).rejects.toThrow(
      /ssrf|traversal|path/i,
    );
    await expect(request({ method: "GET", path: "/rest/api/3/%2e%2e/secret" })).rejects.toThrow(
      /ssrf|traversal|path/i,
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("when readOnly is true, blocks mutating methods and allows GET, HEAD, and safe read-only POST endpoints", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ issues: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(createTestConfig({ readOnly: true }), fetchMock);

    await expect(request({ method: "DELETE", path: "/rest/api/3/issue/PROJ-1" })).rejects.toThrow(
      /read-only/i,
    );
    await expect(
      request({ method: "PUT", path: "/rest/api/3/issue/PROJ-1", body: {} }),
    ).rejects.toThrow(/read-only/i);
    await expect(
      request({ method: "PATCH", path: "/rest/api/3/issue/PROJ-1", body: {} }),
    ).rejects.toThrow(/read-only/i);
    await expect(
      request({ method: "POST", path: "/rest/api/3/issue", body: { fields: {} } }),
    ).rejects.toThrow(/read-only/i);

    expect(fetchMock).not.toHaveBeenCalled();

    const jqlResult = await request({
      method: "POST",
      path: "/rest/api/3/search/jql",
      body: { jql: "project = PROJ" },
    });
    const getResult = await request({
      method: "GET",
      path: "/rest/api/3/myself",
    });

    expect(jqlResult).toEqual({ issues: [] });
    expect(getResult).toEqual({ issues: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("when path starts with /rest/servicedeskapi/, injects X-ExperimentalApi: opt-in automatically", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ values: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(createTestConfig(), fetchMock);
    await request({ method: "GET", path: "/rest/servicedeskapi/servicedesk" });
    await request({ method: "GET", path: "/rest/api/3/myself" });

    const jsmInit = fetchMock.mock.calls[0]?.[1];
    const jsmHeaders = new Headers(jsmInit?.headers);
    expect(jsmHeaders.get("X-ExperimentalApi")).toBe("opt-in");

    const platformInit = fetchMock.mock.calls[1]?.[1];
    const platformHeaders = new Headers(platformInit?.headers);
    expect(platformHeaders.get("X-ExperimentalApi")).toBeNull();
  });

  it("when using OAuth config, prefixes requests with /ex/jira/<cloudId> and Bearer auth", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ accountId: "123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(
      createTestConfig({
        auth: { mode: "oauth", cloudId: "cloud-42", accessToken: "oauth-jwt" },
      }),
      fetchMock,
    );

    await request({
      method: "GET",
      path: "/rest/api/3/myself",
      query: { expand: "groups", unused: undefined },
    });

    const [calledUrl, calledInit] = fetchMock.mock.calls[0] ?? [];
    expect(String(calledUrl)).toBe(
      "https://api.atlassian.com/ex/jira/cloud-42/rest/api/3/myself?expand=groups",
    );
    const headers = new Headers(calledInit?.headers);
    expect(headers.get("Authorization")).toBe("Bearer oauth-jwt");
  });

  it("when Jira returns 429 with Retry-After: 0, retries up to maxRetries and returns parsed JSON on recovery", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("Rate limited", { status: 429, headers: { "Retry-After": "0" } }),
      )
      .mockResolvedValueOnce(
        new Response("Service unavailable", { status: 503, headers: { "Retry-After": "0" } }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const request = createJiraRequester(createTestConfig({ maxRetries: 2 }), fetchMock);
    const result = await request({ method: "GET", path: "/rest/api/3/myself" });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("when retries are exhausted on 503, throws JiraApiError with status 503", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ errorMessages: ["Busy"] }), {
        status: 503,
        headers: { "Retry-After": "0", "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(createTestConfig({ maxRetries: 1 }), fetchMock);

    await expect(request({ method: "GET", path: "/rest/api/3/myself" })).rejects.toMatchObject({
      name: "JiraApiError",
      status: 503,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("when Jira returns 400 with errorMessages and errors, throws structured JiraApiError containing both", async () => {
    const errorPayload = {
      errorMessages: ["Issue create failed"],
      errors: {
        summary: "You must specify a summary of the issue.",
      },
    };
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(errorPayload), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(createTestConfig(), fetchMock);

    let caught: unknown;
    try {
      await request({
        method: "POST",
        path: "/rest/api/3/issue",
        body: { fields: {} },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(JiraApiError);
    const apiError = caught as JiraApiError;
    expect(apiError.status).toBe(400);
    expect(apiError.message).toContain("Issue create failed");
    expect(apiError.message).toContain("You must specify a summary of the issue.");
    expect(apiError.details).toEqual({
      errorMessages: ["Issue create failed"],
      errors: {
        summary: "You must specify a summary of the issue.",
      },
    });
  });

  it("blocks encoded traversal, hash fragments, control chars, and empty paths before fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const request = createJiraRequester(
      createTestConfig({
        auth: { mode: "pat", baseUrl: "https://acme.atlassian.net/jira", pat: "pat-secret" },
      }),
      fetchMock,
    );

    await expect(request({ method: "GET", path: "" })).rejects.toThrow(/ssrf/i);
    await expect(request({ method: "GET", path: "/rest/api/3/\nsecret" })).rejects.toThrow(/ssrf/i);
    await expect(request({ method: "GET", path: "/rest/api/3/myself#frag" })).rejects.toThrow(
      /ssrf/i,
    );
    await expect(request({ method: "GET", path: "/rest/api/3/%2f..%2fsecret" })).rejects.toThrow(
      /ssrf/i,
    );
    await expect(request({ method: "GET", path: "/rest/api/3/..%2fsecret" })).rejects.toThrow(
      /ssrf/i,
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves context path and merges inline path query params with options.query", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(
      createTestConfig({
        auth: { mode: "pat", baseUrl: "https://acme.atlassian.net/jira", pat: "pat-secret" },
      }),
      fetchMock,
    );

    await request({
      method: "GET",
      path: "/rest/api/3/issue/PROJ-1?expand=changelog",
      query: { fields: "summary" },
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://acme.atlassian.net/jira/rest/api/3/issue/PROJ-1?expand=changelog&fields=summary",
    );
  });

  it("permits HEAD and all SAFE_READ_ONLY_POST_PATHS in OAuth readOnly mode", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(
      createTestConfig({
        auth: { mode: "oauth", cloudId: "cloud-1", accessToken: "tok" },
        readOnly: true,
      }),
      fetchMock,
    );

    const safePaths = [
      "/rest/api/3/search/jql",
      "/rest/api/3/search/id",
      "/rest/api/3/search/approximate-count",
      "/rest/api/3/jql/parse",
      "/rest/api/3/jql/match",
      "/rest/api/3/expression/evaluate",
      "/rest/api/3/expression/analyse",
    ];

    await request({ method: "HEAD", path: "/rest/api/3/myself" });
    for (const path of safePaths) {
      await request({ method: "POST", path, body: {} });
    }

    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("blocks removed Jira endpoints before fetch in both read-only and read-write modes with replacement guidance", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    for (const readOnly of [true, false]) {
      const request = createJiraRequester(createTestConfig({ readOnly }), fetchMock);
      for (const entry of REMOVED_JIRA_ENDPOINTS) {
        await expect(request({ method: entry.method, path: entry.path })).rejects.toThrow(
          new RegExp(`Deprecated Jira endpoint blocked.*${entry.replacement.replace("/", "\\/")}`),
        );
      }
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ensures no path in SAFE_READ_ONLY_POST_PATHS is removed or marked deprecated in bundled Platform spec", () => {
    const spec = loadJiraSpec(["platform"]);

    for (const path of SAFE_READ_ONLY_POST_PATHS) {
      expect(isRemovedJiraEndpoint("POST", path)).toBe(false);
      const pathItem = spec.paths[path] as Record<string, unknown> | undefined;
      const postOp = pathItem?.post as Record<string, unknown> | undefined;
      expect(postOp?.deprecated).not.toBe(true);
    }
  });

  it("normalizes JSM errorMessage and plain-text errors and honors maxRetries=0", async () => {
    const pastDate = new Date(Date.now() - 10_000).toUTCString();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ errorMessage: "Service desk forbidden" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response("Gateway broken", {
          status: 502,
          headers: { "Content-Type": "text/plain" },
        }),
      )
      .mockResolvedValueOnce(
        new Response("Too many requests", {
          status: 429,
          headers: { "Retry-After": pastDate },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ recovered: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const noRetry = createJiraRequester(createTestConfig({ maxRetries: 0 }), fetchMock);
    await expect(
      noRetry({ method: "GET", path: "/rest/servicedeskapi/servicedesk" }),
    ).rejects.toMatchObject({
      name: "JiraApiError",
      status: 403,
      details: { errorMessages: ["Service desk forbidden"], errors: {} },
    });
    await expect(noRetry({ method: "GET", path: "/rest/api/3/myself" })).rejects.toMatchObject({
      name: "JiraApiError",
      status: 502,
      details: { errorMessages: ["Gateway broken"], errors: {} },
    });

    const withRetry = createJiraRequester(createTestConfig({ maxRetries: 1 }), fetchMock);
    await expect(withRetry({ method: "GET", path: "/rest/api/3/myself" })).resolves.toEqual({
      recovered: true,
    });
  });

  it("handles 204 No Content and rawBody requests cleanly", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response("plain text", {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        }),
      );

    const request = createJiraRequester(createTestConfig(), fetchMock);

    const empty = await request({
      method: "DELETE",
      path: "/rest/api/3/issue/PROJ-1",
    });
    expect(empty).toBeUndefined();

    const text = await request({
      method: "POST",
      path: "/rest/api/3/issue/PROJ-1/attachments",
      body: "raw-payload",
      contentType: "text/plain",
      rawBody: true,
    });
    expect(text).toBe("plain text");

    const secondInit = fetchMock.mock.calls[1]?.[1];
    expect(secondInit?.body).toBe("raw-payload");
    expect(new Headers(secondInit?.headers).get("Content-Type")).toBe("text/plain");
  });
});
