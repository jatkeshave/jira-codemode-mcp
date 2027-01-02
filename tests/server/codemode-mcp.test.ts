import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NodeSandboxExecutor } from "../../src/executors/node-sandbox-executor.js";
import type { JiraConfig } from "../../src/jira/config.js";
import { createJiraMcpServer } from "../../src/server/create-server.js";
import { JIRA_CODEMODE_INSTRUCTIONS } from "../../src/server/instructions.js";

function createTestConfig(overrides: Partial<JiraConfig> = {}): JiraConfig {
  return {
    auth: {
      mode: "basic",
      baseUrl: "https://acme.atlassian.net",
      email: "bot@acme.com",
      apiToken: "super-secret-token",
    },
    specs: ["platform", "agile", "jsm"],
    readOnly: false,
    timeoutMs: 10_000,
    maxRetries: 1,
    version: "0.1.0",
    ...overrides,
  };
}

function extractTextContent(result: unknown): string {
  const record = result as { content?: Array<{ type?: string; text?: string }> };
  return (record.content ?? [])
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text ?? "")
    .join("\n");
}

describe("createJiraMcpServer", () => {
  const closeables: Array<() => Promise<void>> = [];

  afterEach(async () => {
    vi.unstubAllEnvs();
    while (closeables.length > 0) {
      const closeFn = closeables.pop();
      if (closeFn) {
        await closeFn();
      }
    }
  });

  async function connectClient(config: JiraConfig, fetchImpl?: typeof fetch): Promise<Client> {
    const server = createJiraMcpServer(config, new NodeSandboxExecutor(), fetchImpl);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-client", version: "1.0.0" });

    await server.connect(serverTransport);
    await client.connect(clientTransport);

    closeables.push(async () => {
      await client.close();
      await server.close();
    });

    return client;
  }

  it("exports concise Jira Code Mode instructions covering API namespaces, JQL search, ADF v1, lifecycle pre-checks, and companion skills", () => {
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("/rest/api/3/");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("/rest/agile/1.0/");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("/rest/servicedeskapi/");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("POST /rest/api/3/search/jql");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("nextPageToken");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("fields");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain('"doc"');
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("version: 1");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain(
      "POST /rest/servicedeskapi/request/{issueIdOrKey}/comment",
    );
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("plain-string");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("public: true | false");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain(
      "GET /rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes",
    );
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("{issueTypeId}");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("monolithic `/rest/api/3/issue/createmeta`");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain(
      "GET /rest/api/3/issue/{key}/transitions?expand=transitions.fields",
    );
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("read existing rich-text fields with `GET`");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("jira-cloud");
    expect(JIRA_CODEMODE_INSTRUCTIONS).toContain("atlassian-adf");
    expect(JIRA_CODEMODE_INSTRUCTIONS.length).toBeLessThan(1650);
  });

  it("listTools() exposes search and execute tools with a compact token footprint", async () => {
    const client = await connectClient(createTestConfig());
    expect(client.getServerVersion()).toMatchObject({
      name: "@jatkeshave/jira-codemode-mcp",
      version: "0.1.0",
    });
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(["search", "execute"]);

    const serializedSize = JSON.stringify(tools).length;
    expect(serializedSize).toBeLessThan(6500);

    const executeTool = tools.find((tool) => tool.name === "execute");
    expect(executeTool?.description).toContain("POST /rest/api/3/search/jql");
    expect(executeTool?.description).toContain("/rest/agile/1.0/");
    expect(executeTool?.description).toContain("/rest/servicedeskapi/");
    expect(executeTool?.description).toContain("jira-cloud");
    expect(executeTool?.description).toContain("atlassian-adf");
    expect(executeTool?.description).toContain("transitions?expand=transitions.fields");
  });

  it("calling search discovers Platform, Agile, and JSM operations and handles circular $refs safely", async () => {
    const client = await connectClient(createTestConfig());

    const result = await client.callTool({
      name: "search",
      arguments: {
        code: `async () => {
          const spec = await codemode.spec();
          const hasSearchJql = Boolean(spec.paths["/rest/api/3/search/jql"]?.post);
          const hasAgileBoard = Boolean(spec.paths["/rest/agile/1.0/board"]?.get);
          const hasJsmDesk = Boolean(spec.paths["/rest/servicedeskapi/servicedesk"]?.get);
          const searchOp = spec.paths["/rest/api/3/search/jql"]?.post;
          const issueOp = spec.paths["/rest/api/3/issue"]?.post;
          const jsmTags = spec.paths["/rest/servicedeskapi/servicedesk"]?.get?.tags ?? [];
          const agileTags = spec.paths["/rest/agile/1.0/board"]?.get?.tags ?? [];
          const archiveSchema = spec.components?.schemas?.LinkGroup;
          const hasCircularMarker = JSON.stringify(archiveSchema).includes('"$circular"');
          return {
            totalPaths: Object.keys(spec.paths).length,
            hasSearchJql,
            hasAgileBoard,
            hasJsmDesk,
            hasRemovedCreatemeta: Boolean(spec.paths["/rest/api/3/issue/createmeta"]),
            hasSplitCreatemetaTypes: Boolean(
              spec.paths["/rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes"]?.get,
            ),
            hasSplitCreatemetaFields: Boolean(
              spec.paths["/rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes/{issueTypeId}"]
                ?.get,
            ),
            searchSummary: searchOp?.summary ?? null,
            hasResolvedSearchBody: Boolean(searchOp?.requestBody?.content?.["application/json"]?.schema),
            hasIssuePostBody: Boolean(issueOp?.requestBody?.content?.["application/json"]),
            hasCircularMarker,
            jsmTags,
            agileTags,
          };
        }`,
      },
    });

    expect(result.isError).not.toBe(true);
    const parsed = JSON.parse(extractTextContent(result)) as {
      totalPaths: number;
      hasSearchJql: boolean;
      hasAgileBoard: boolean;
      hasJsmDesk: boolean;
      hasRemovedCreatemeta: boolean;
      hasSplitCreatemetaTypes: boolean;
      hasSplitCreatemetaFields: boolean;
      searchSummary: string | null;
      hasResolvedSearchBody: boolean;
      hasIssuePostBody: boolean;
      hasCircularMarker: boolean;
      jsmTags: string[];
      agileTags: string[];
    };

    expect(parsed.totalPaths).toBeGreaterThan(500);
    expect(parsed.hasSearchJql).toBe(true);
    expect(parsed.hasAgileBoard).toBe(true);
    expect(parsed.hasJsmDesk).toBe(true);
    expect(parsed.hasRemovedCreatemeta).toBe(false);
    expect(parsed.hasSplitCreatemetaTypes).toBe(true);
    expect(parsed.hasSplitCreatemetaFields).toBe(true);
    expect(parsed.searchSummary).toBeTruthy();
    expect(parsed.hasResolvedSearchBody).toBe(true);
    expect(parsed.hasIssuePostBody).toBe(true);
    expect(parsed.hasCircularMarker).toBe(true);
    expect(parsed.agileTags.some((tag) => tag.startsWith("[Agile]"))).toBe(true);
    expect(parsed.jsmTags.some((tag) => tag.startsWith("[JSM]"))).toBe(true);
  });

  it("filters loaded OpenAPI endpoints when config.specs specifies a subset", async () => {
    const client = await connectClient(createTestConfig({ specs: ["agile"] }));
    const result = await client.callTool({
      name: "search",
      arguments: {
        code: `async () => {
          const spec = await codemode.spec();
          return {
            hasAgile: Boolean(spec.paths["/rest/agile/1.0/board"]?.get),
            hasPlatform: Boolean(spec.paths["/rest/api/3/search/jql"]?.post),
          };
        }`,
      },
    });

    expect(result.isError).not.toBe(true);
    expect(JSON.parse(extractTextContent(result))).toEqual({
      hasAgile: true,
      hasPlatform: false,
    });
  });

  it("calling execute chains Agile active-sprint lookup and Platform JQL search against mock fetch without leaking secrets", async () => {
    vi.stubEnv("JIRA_API_TOKEN", "host-secret-must-stay-out");
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/rest/agile/1.0/board") {
        return new Response(JSON.stringify({ values: [{ id: 12, name: "Platform Board" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.pathname === "/rest/agile/1.0/board/12/sprint") {
        return new Response(
          JSON.stringify({ values: [{ id: 88, name: "Sprint 42", state: "active" }] }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      if (url.pathname === "/rest/api/3/search/jql" && init?.method === "POST") {
        const body = JSON.parse(String(init.body ?? "{}")) as { jql?: string; fields?: string[] };
        return new Response(
          JSON.stringify({
            issues: [
              {
                key: "ENG-101",
                fields: {
                  summary: `Matched ${body.jql}`,
                  status: { name: "In Progress" },
                },
              },
            ],
            nextPageToken: null,
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response(JSON.stringify({ errorMessages: ["Unexpected path"] }), { status: 404 });
    });

    const client = await connectClient(createTestConfig({ readOnly: true }), fetchMock);
    const result = await client.callTool({
      name: "execute",
      arguments: {
        code: `async () => {
          const boards = await codemode.request({
            method: "GET",
            path: "/rest/agile/1.0/board",
            query: { maxResults: 1 },
          });
          const boardId = boards.values[0].id;
          const sprints = await codemode.request({
            method: "GET",
            path: "/rest/agile/1.0/board/" + boardId + "/sprint",
            query: { state: "active" },
          });
          const sprint = sprints.values[0];
          const jqlResult = await codemode.request({
            method: "POST",
            path: "/rest/api/3/search/jql",
            body: {
              jql: "sprint = " + sprint.id,
              fields: ["summary", "status"],
              maxResults: 10,
            },
          });
          return {
            envType: typeof process,
            boardName: boards.values[0].name,
            sprintName: sprint.name,
            issues: jqlResult.issues.map((i) => ({ key: i.key, summary: i.fields.summary })),
          };
        }`,
      },
    });

    expect(result.isError).not.toBe(true);
    expect(JSON.parse(extractTextContent(result))).toEqual({
      envType: "undefined",
      boardName: "Platform Board",
      sprintName: "Sprint 42",
      issues: [{ key: "ENG-101", summary: "Matched sprint = 88" }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Verify read-only blocks DELETE through the execute MCP tool
    const blocked = await client.callTool({
      name: "execute",
      arguments: {
        code: `async () => {
          return await codemode.request({ method: "DELETE", path: "/rest/api/3/issue/ENG-101" });
        }`,
      },
    });

    expect(blocked.isError).toBe(true);
    expect(extractTextContent(blocked)).toMatch(/read-only/i);
  });

  it("blocks removed /rest/api/3/expression/eval inside execute with replacement guidance without calling fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = await connectClient(createTestConfig({ readOnly: false }), fetchMock);

    const blocked = await client.callTool({
      name: "execute",
      arguments: {
        code: `async () => {
          return await codemode.request({
            method: "POST",
            path: "/rest/api/3/expression/eval",
            body: { expression: "1+1" },
          });
        }`,
      },
    });

    expect(blocked.isError).toBe(true);
    expect(extractTextContent(blocked)).toContain("Deprecated Jira endpoint blocked");
    expect(extractTextContent(blocked)).toContain("POST /rest/api/3/expression/evaluate");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks removed GET /rest/api/3/issue/createmeta (CHANGE-1304) inside execute while allowing split createmeta routes", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ issueTypes: [{ id: "10001" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const client = await connectClient(createTestConfig({ readOnly: false }), fetchMock);

    const blocked = await client.callTool({
      name: "execute",
      arguments: {
        code: `async () => {
          return await codemode.request({
            method: "GET",
            path: "/rest/api/3/issue/createmeta",
          });
        }`,
      },
    });

    expect(blocked.isError).toBe(true);
    const blockedText = extractTextContent(blocked);
    expect(blockedText).toContain("Deprecated Jira endpoint blocked");
    expect(blockedText).toContain("CHANGE-1304");
    expect(blockedText).toContain(
      "GET /rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes and GET /rest/api/3/issue/createmeta/{projectIdOrKey}/issuetypes/{issueTypeId}",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    const allowed = await client.callTool({
      name: "execute",
      arguments: {
        code: `async () => {
          const types = await codemode.request({
            method: "GET",
            path: "/rest/api/3/issue/createmeta/PROJ/issuetypes",
          });
          const fields = await codemode.request({
            method: "GET",
            path: "/rest/api/3/issue/createmeta/PROJ/issuetypes/10001",
          });
          return { types, fields };
        }`,
      },
    });

    expect(allowed.isError).not.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
