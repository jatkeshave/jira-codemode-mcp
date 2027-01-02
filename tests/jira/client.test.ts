import { describe, expect, it, vi } from "vitest";
import {
  createJiraRequester,
  JiraApiError,
  SAFE_READ_ONLY_POST_PATHS,
} from "../../src/jira/client.js";
import type { JiraConfig } from "../../src/jira/config.js";
import {
  findRemovedJiraEndpoint,
  isRemovedJiraEndpoint,
  REMOVED_JIRA_ENDPOINTS,
} from "../../src/jira/deprecated-endpoints.js";
import { loadJiraSpec } from "../../src/spec/load-spec.js";
import { createSeededRng, pickOne, randomInt, randomString } from "../helpers/seeded-fuzz.js";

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
          `Deprecated Jira endpoint blocked: ${entry.method} ${entry.path} has been removed (${entry.changeId}). Use ${entry.replacement} instead.`,
        );
      }
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks monolithic GET /rest/api/3/issue/createmeta (CHANGE-1304) before fetch while allowing split createmeta project/issuetype endpoints", async () => {
    const replacement =
      "GET /rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes and GET /rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes/{issueTypeId}";

    expect(isRemovedJiraEndpoint("GET", "/rest/api/3/issue/createmeta")).toBe(true);
    expect(isRemovedJiraEndpoint("GET", "/rest/api/3/issue/createmeta/PROJ/issuetypes")).toBe(
      false,
    );
    expect(isRemovedJiraEndpoint("GET", "/rest/api/3/issue/createmeta/PROJ/issuetypes/10001")).toBe(
      false,
    );

    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ issueTypes: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(createTestConfig({ readOnly: true }), fetchMock);

    for (const blockedPath of [
      "/rest/api/3/issue/createmeta",
      "/rest/api/3/issue/createmeta/",
      "/rest/api/3/issue/createmeta?projectKeys=PROJ",
    ]) {
      await expect(request({ method: "GET", path: blockedPath })).rejects.toThrow("CHANGE-1304");
      await expect(request({ method: "GET", path: blockedPath })).rejects.toThrow(replacement);
    }

    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      request({ method: "GET", path: "/rest/api/3/issue/createmeta/PROJ/issuetypes" }),
    ).resolves.toEqual({ issueTypes: [] });
    await expect(
      request({ method: "GET", path: "/rest/api/3/issue/createmeta/PROJ/issuetypes/10001" }),
    ).resolves.toEqual({ issueTypes: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const spec = loadJiraSpec(["platform"]);
    expect(spec.paths).not.toHaveProperty("/rest/api/3/issue/createmeta");
    expect(spec.paths).toHaveProperty("/rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes");
    expect(spec.paths).toHaveProperty(
      "/rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes/{issueTypeId}",
    );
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

  it("auto-injects X-Atlassian-Token: no-check on all 5 upload POST patterns (and keeps X-ExperimentalApi on JSM attachTemporaryFile)", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(createTestConfig(), fetchMock);

    const attachmentForm = new FormData();
    attachmentForm.append("file", new Blob(["hello"], { type: "text/plain" }), "note.txt");
    await request({
      method: "POST",
      path: "/rest/api/3/issue/PROJ-1/attachments",
      body: attachmentForm,
    });

    await request({
      method: "POST",
      path: "/rest/api/3/issuetype/10001/avatar2",
      body: new Blob(["png"], { type: "image/png" }),
    });

    await request({
      method: "POST",
      path: "/rest/api/3/project/PROJ/avatar2?size=48",
      body: new Blob(["png"], { type: "image/png" }),
    });

    await request({
      method: "POST",
      path: "/rest/api/3/universal_avatar/type/project/owner/10000",
      body: new Blob(["png"], { type: "image/png" }),
    });

    const jsmForm = new FormData();
    jsmForm.append("file", new Blob(["hello"], { type: "text/plain" }), "note.txt");
    await request({
      method: "POST",
      path: "/rest/servicedeskapi/servicedesk/4/attachTemporaryFile",
      body: jsmForm,
    });

    expect(fetchMock).toHaveBeenCalledTimes(5);

    const attachmentInit = fetchMock.mock.calls[0]?.[1];
    const attachmentHeaders = new Headers(attachmentInit?.headers);
    expect(attachmentInit?.body).toBe(attachmentForm);
    expect(attachmentHeaders.get("X-Atlassian-Token")).toBe("no-check");
    expect(attachmentHeaders.get("X-ExperimentalApi")).toBeNull();
    expect(attachmentHeaders.get("Content-Type")).toBeNull();

    for (const index of [1, 2, 3]) {
      const headers = new Headers(fetchMock.mock.calls[index]?.[1]?.headers);
      expect(headers.get("X-Atlassian-Token")).toBe("no-check");
      expect(headers.get("X-ExperimentalApi")).toBeNull();
    }

    const jsmInit = fetchMock.mock.calls[4]?.[1];
    const jsmHeaders = new Headers(jsmInit?.headers);
    expect(jsmInit?.body).toBe(jsmForm);
    expect(jsmHeaders.get("X-Atlassian-Token")).toBe("no-check");
    expect(jsmHeaders.get("X-ExperimentalApi")).toBe("opt-in");
    expect(jsmHeaders.get("Content-Type")).toBeNull();
  });

  it("does not inject X-Atlassian-Token on non-upload POST or GET requests", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(createTestConfig(), fetchMock);

    await request({ method: "POST", path: "/rest/api/3/issue", body: { fields: {} } });
    await request({
      method: "POST",
      path: "/rest/api/3/search/jql",
      body: { jql: "project = PROJ" },
    });
    await request({
      method: "POST",
      path: "/rest/servicedeskapi/request/SD-1/comment",
      body: { body: "Plain text", public: true },
    });
    await request({
      method: "GET",
      path: "/rest/api/3/universal_avatar/type/project/owner/10000",
    });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const index of [0, 1, 3]) {
      const headers = new Headers(fetchMock.mock.calls[index]?.[1]?.headers);
      expect(headers.get("X-Atlassian-Token")).toBeNull();
    }

    const jsmCommentHeaders = new Headers(fetchMock.mock.calls[2]?.[1]?.headers);
    expect(jsmCommentHeaders.get("X-ExperimentalApi")).toBe("opt-in");
    expect(jsmCommentHeaders.get("X-Atlassian-Token")).toBeNull();
  });

  it("blocks all 5 upload POST endpoints in read-only mode before calling fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const request = createJiraRequester(createTestConfig({ readOnly: true }), fetchMock);

    const uploadPaths = [
      "/rest/api/3/issue/PROJ-1/attachments",
      "/rest/api/3/issuetype/10001/avatar2",
      "/rest/api/3/project/PROJ/avatar2?size=48",
      "/rest/api/3/universal_avatar/type/project/owner/10000",
      "/rest/servicedeskapi/servicedesk/4/attachTemporaryFile",
    ];

    for (const path of uploadPaths) {
      await expect(request({ method: "POST", path, body: new FormData() })).rejects.toThrow(
        /read-only/i,
      );
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("kills XSRF regex anchor, segment-wildcard, token, and method mutants via single-rule syntax mutations", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const request = createJiraRequester(createTestConfig(), fetchMock);

    const mutatedNonUploadPostPaths = [
      // Prefix mutations (kill dropped ^ anchor)
      "/prefix/rest/api/3/issue/PROJ-1/attachments",
      "/prefix/rest/api/3/issuetype/10001/avatar2",
      "/prefix/rest/api/3/project/PROJ/avatar2",
      "/prefix/rest/api/3/universal_avatar/type/project/owner/10000",
      "/prefix/rest/servicedeskapi/servicedesk/4/attachTemporaryFile",
      // Suffix mutations (kill dropped $ anchor)
      "/rest/api/3/issue/PROJ-1/attachments/extra",
      "/rest/api/3/issuetype/10001/avatar2/extra",
      "/rest/api/3/project/PROJ/avatar2/extra",
      "/rest/api/3/universal_avatar/type/project/owner/10000/extra",
      "/rest/servicedeskapi/servicedesk/4/attachTemporaryFile/extra",
      // Extra-slash segment mutations (kill [^/]+ -> .+ wildcard mutants)
      "/rest/api/3/issue/PROJ-1/sub/attachments",
      "/rest/api/3/issuetype/10001/sub/avatar2",
      "/rest/api/3/project/PROJ/sub/avatar2",
      "/rest/api/3/universal_avatar/type/project/sub/owner/10000",
      "/rest/api/3/universal_avatar/type/project/owner/10000/sub",
      "/rest/servicedeskapi/servicedesk/4/sub/attachTemporaryFile",
      // Token mutations (kill avatar2 -> avatar, issuetype|project -> [^/]+, attachments -> attachment)
      "/rest/api/3/project/PROJ/avatar",
      "/rest/api/3/issuetype/10001/avatar",
      "/rest/api/3/user/10001/avatar2",
      "/rest/api/3/issue/PROJ-1/attachment",
      "/rest/api/3/issue//attachments",
    ];

    for (const path of mutatedNonUploadPostPaths) {
      await request({ method: "POST", path, body: {} });
      const init = fetchMock.mock.calls.at(-1)?.[1];
      const headers = new Headers(init?.headers);
      expect(
        headers.get("X-Atlassian-Token"),
        `expected no XSRF header on POST ${path}`,
      ).toBeNull();
    }

    // Method equivalence partitions on valid upload routes (kills dropped method === "POST" guard)
    const uploadRoutes = [
      "/rest/api/3/issue/PROJ-1/attachments",
      "/rest/api/3/issuetype/10001/avatar2",
      "/rest/api/3/project/PROJ/avatar2",
      "/rest/api/3/universal_avatar/type/project/owner/10000",
      "/rest/servicedeskapi/servicedesk/4/attachTemporaryFile",
    ];
    for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE"] as const) {
      for (const path of uploadRoutes) {
        await request({ method, path });
        const init = fetchMock.mock.calls.at(-1)?.[1];
        const headers = new Headers(init?.headers);
        expect(
          headers.get("X-Atlassian-Token"),
          `expected no XSRF header on ${method} ${path}`,
        ).toBeNull();
      }
    }
  });

  it("satisfies MC/DC independence pairs on deprecated-endpoint normalization and trailing-slash handling", () => {
    // (length > 1 = T, endsWith("/") = T)
    expect(isRemovedJiraEndpoint("GET", "/rest/api/3/issue/createmeta/")).toBe(true);
    expect(isRemovedJiraEndpoint("get", "///rest//api/3/issue/createmeta///")).toBe(true);
    // (length > 1 = T, endsWith("/") = F)
    expect(isRemovedJiraEndpoint("GET", "/rest/api/3/issue/createmeta")).toBe(true);
    // (length > 1 = F, endsWith("/") = T) -> root path must not crash or slice to ""
    expect(isRemovedJiraEndpoint("GET", "/")).toBe(false);
    // (length > 1 = F, endsWith("/") = F)
    expect(isRemovedJiraEndpoint("GET", "")).toBe(false);
    expect(findRemovedJiraEndpoint(" GET ", "/rest/api/3/issue/createmeta/")).toMatchObject({
      changeId: "CHANGE-1304",
    });
  });

  it("applies 3-value BVA to Retry-After cap (MAX_RETRY_DELAY_MS = 30_000) and maxRetries boundaries", async () => {
    vi.useFakeTimers();
    try {
      const retryCases: Array<{ retryAfter: string; expectedDelayMs: number }> = [
        { retryAfter: "0", expectedDelayMs: 0 },
        { retryAfter: "0.001", expectedDelayMs: 1 },
        { retryAfter: "29.999", expectedDelayMs: 29_999 },
        { retryAfter: "30", expectedDelayMs: 30_000 },
        { retryAfter: "30.001", expectedDelayMs: 30_000 },
      ];

      for (const { retryAfter, expectedDelayMs } of retryCases) {
        const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
        const fetchMock = vi
          .fn<typeof fetch>()
          .mockResolvedValueOnce(
            new Response("Rate limited", { status: 429, headers: { "Retry-After": retryAfter } }),
          )
          .mockResolvedValueOnce(
            new Response(JSON.stringify({ ok: true }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );

        const request = createJiraRequester(createTestConfig({ maxRetries: 1 }), fetchMock);
        const promise = request({ method: "GET", path: "/rest/api/3/myself" });
        await vi.runAllTimersAsync();
        await expect(promise).resolves.toEqual({ ok: true });

        if (expectedDelayMs === 0) {
          expect(setTimeoutSpy).not.toHaveBeenCalled();
        } else {
          const observedDelays = setTimeoutSpy.mock.calls.map((call) => call[1]);
          expect(observedDelays).toContain(expectedDelayMs);
        }
        setTimeoutSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("property: findRemovedJiraEndpoint is invariant to redundant slashes, trailing slash, and method casing", () => {
    const rng = createSeededRng(0x5eed1234);
    const childSuffixes = ["/extra", "/PROJ/issuetypes", "/PROJ/issuetypes/10001", "/jql"];

    for (let i = 0; i < 500; i += 1) {
      const entry = pickOne(rng, REMOVED_JIRA_ENDPOINTS);
      const segments = entry.path.split("/").filter((segment) => segment.length > 0);
      const mutatedPath =
        "/".repeat(randomInt(rng, 1, 3)) +
        segments.map((segment) => `${segment}${"/".repeat(randomInt(rng, 1, 3))}`).join("") +
        (rng() < 0.5 ? "/" : "");
      const cleanMutated =
        mutatedPath.endsWith("/") && rng() < 0.5 ? mutatedPath.slice(0, -1) : mutatedPath;
      const mixedMethod =
        " ".repeat(randomInt(rng, 0, 2)) +
        entry.method
          .split("")
          .map((ch) => (rng() < 0.5 ? ch.toLowerCase() : ch.toUpperCase()))
          .join("") +
        " ".repeat(randomInt(rng, 0, 2));

      expect(findRemovedJiraEndpoint(mixedMethod, cleanMutated)).toEqual(entry);
      const childPath = `${entry.path}${pickOne(rng, childSuffixes)}`;
      expect(findRemovedJiraEndpoint(mixedMethod, childPath)).toBeUndefined();
    }
  });

  it("property: XSRF header injection obeys exact bidirectional template oracle across 1,000 generated cases", async () => {
    const rng = createSeededRng(0xc0de5eed);
    const segAlphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_";
    const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", " post "];
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const request = createJiraRequester(createTestConfig(), fetchMock);

    for (let i = 0; i < 1_000; i += 1) {
      const a = randomString(rng, segAlphabet, 1, 10);
      const b = randomString(rng, segAlphabet, 1, 10);
      const kind = randomInt(rng, 0, 6);
      const method = pickOne(rng, methods);
      let path: string;
      let matchesUploadTemplate: boolean;

      switch (kind) {
        case 0:
          path = `/rest/api/3/issue/${a}/attachments`;
          matchesUploadTemplate = true;
          break;
        case 1:
          path = `/rest/api/3/${rng() < 0.5 ? "issuetype" : "project"}/${a}/avatar2`;
          matchesUploadTemplate = true;
          break;
        case 2:
          path = `/rest/api/3/universal_avatar/type/${a}/owner/${b}`;
          matchesUploadTemplate = true;
          break;
        case 3:
          path = `/rest/servicedeskapi/servicedesk/${a}/attachTemporaryFile`;
          matchesUploadTemplate = true;
          break;
        case 4:
          path = `/rest/api/3/issue/${a}/attachments/${b}`;
          matchesUploadTemplate = false;
          break;
        case 5:
          path = `/rest/api/3/project/${a}/avatar`;
          matchesUploadTemplate = false;
          break;
        default:
          path = `/rest/servicedeskapi/request/${a}/comment`;
          matchesUploadTemplate = false;
          break;
      }

      const expectedXsrf = method.trim().toUpperCase() === "POST" && matchesUploadTemplate;
      await request({ method, path });
      const headers = new Headers(fetchMock.mock.calls.at(-1)?.[1]?.headers);
      expect(headers.get("X-Atlassian-Token")).toBe(expectedXsrf ? "no-check" : null);
    }
  });

  it("fuzz: SSRF guard never leaks off-origin requests or crashes on mutated untrusted paths (5s bound)", async () => {
    const rng = createSeededRng(0xfa22cafe);
    const fuzzAlphabet = "abcABC0123/\\.?#%&=:@-_~!$'()*+,;\n\r\t\x00\x7f";
    const prefixes = [
      "",
      "/",
      "//",
      "http://evil.example/",
      "https://evil.example/",
      "file:///",
      "javascript:",
      "/rest/api/3/",
      "/rest/api/3/%2e%2e/",
      "/rest/api/3/%5c/",
      "/rest/api/3/%zz/",
    ];
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const request = createJiraRequester(createTestConfig({ readOnly: true }), fetchMock);
    const deadline = Date.now() + 5_000;
    let iterations = 0;

    while (iterations < 2_000 && Date.now() < deadline) {
      iterations += 1;
      const candidate = `${pickOne(rng, prefixes)}${randomString(rng, fuzzAlphabet, 0, 24)}`;
      try {
        await request({ method: "GET", path: candidate });
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
      }
    }

    expect(iterations).toBeGreaterThanOrEqual(1_000);
    for (const call of fetchMock.mock.calls) {
      const targetUrl = new URL(String(call[0]));
      expect(targetUrl.origin).toBe("https://acme.atlassian.net");
      expect(targetUrl.username).toBe("");
      expect(targetUrl.password).toBe("");
    }
  });
});
