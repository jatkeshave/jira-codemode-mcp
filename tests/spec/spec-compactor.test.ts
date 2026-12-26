import { describe, expect, it } from "vitest";
import { loadJiraSpec } from "../../src/spec/load-spec.js";
import {
  compactAndNamespaceSpec,
  type JiraSpecId,
  mergeJiraSpecs,
  type OpenApiDocument,
} from "../../src/spec/spec-compactor.js";

function createMockSpec(options: {
  title: string;
  path: string;
  tag: string;
  issueMarker: string;
}): OpenApiDocument {
  return {
    openapi: "3.0.1",
    info: {
      title: options.title,
      version: "1.0.0",
      "x-atlassian-source": "internal",
    },
    tags: [
      {
        name: options.tag,
        description: `${options.tag} endpoints`,
      },
    ],
    webhooks: {
      issueCreated: {
        post: {
          summary: "Should be stripped",
        },
      },
    },
    "x-experimental": true,
    paths: {
      [options.path]: {
        get: {
          tags: [options.tag],
          summary: `Get from ${options.title}`,
          "x-atlassian-oauth2-scopes": ["read:jira-work"],
          "x-experimental": true,
          parameters: [
            {
              $ref: "#/components/parameters/PageSizeParam",
            },
          ],
          responses: {
            "200": {
              $ref: "#/components/responses/IssueResponse",
            },
            "400": {
              description: "Bad request",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/ErrorCollection",
                  },
                },
              },
            },
          },
        },
      },
    },
    components: {
      parameters: {
        PageSizeParam: {
          name: "maxResults",
          in: "query",
          schema: { type: "integer" },
        },
      },
      responses: {
        IssueResponse: {
          description: "Success",
          content: {
            "application/json": {
              schema: {
                $ref: "#/components/schemas/PageBean",
              },
            },
          },
        },
      },
      schemas: {
        IssueBean: {
          type: "object",
          properties: {
            marker: { type: "string", enum: [options.issueMarker] },
            assignee: { $ref: "#/components/schemas/UserBean" },
            nestedField: { $ref: "#/components/schemas/IssueBean/properties/marker" },
          },
        },
        UserBean: {
          type: "object",
          properties: {
            accountId: { type: "string" },
          },
        },
        ErrorCollection: {
          type: "object",
          properties: {
            errorMessages: { type: "array", items: { type: "string" } },
          },
        },
        PageBean: {
          type: "object",
          properties: {
            values: {
              type: "array",
              items: { $ref: "#/components/schemas/IssueBean" },
            },
          },
        },
      },
    },
  };
}

describe("compactAndNamespaceSpec and mergeJiraSpecs", () => {
  it("prefixes Agile_ and Jsm_ component schemas and internal $ref pointers without colliding with Platform IssueBean", () => {
    const mockPlatformSpec = createMockSpec({
      title: "Jira Platform",
      path: "/rest/api/3/issue/{issueIdOrKey}",
      tag: "Issues",
      issueMarker: "platform",
    });
    const mockAgileSpec = createMockSpec({
      title: "Jira Agile",
      path: "/rest/agile/1.0/board",
      tag: "Board",
      issueMarker: "agile",
    });
    const mockJsmSpec = createMockSpec({
      title: "Jira Service Management",
      path: "/rest/servicedeskapi/servicedesk",
      tag: "Servicedesk",
      issueMarker: "jsm",
    });

    const platform = compactAndNamespaceSpec(mockPlatformSpec, {
      specId: "platform",
      schemaPrefix: "",
      tagPrefix: "[Platform]",
    });
    const agile = compactAndNamespaceSpec(mockAgileSpec, {
      specId: "agile",
      schemaPrefix: "Agile_",
      tagPrefix: "[Agile]",
    });
    const jsm = compactAndNamespaceSpec(mockJsmSpec, {
      specId: "jsm",
      schemaPrefix: "Jsm_",
      tagPrefix: "[JSM]",
    });

    const merged = mergeJiraSpecs([platform, agile, jsm]);

    expect(Object.keys(merged.components?.schemas ?? {})).toEqual(
      expect.arrayContaining([
        "IssueBean",
        "UserBean",
        "ErrorCollection",
        "PageBean",
        "Agile_IssueBean",
        "Agile_UserBean",
        "Agile_ErrorCollection",
        "Agile_PageBean",
        "Jsm_IssueBean",
        "Jsm_UserBean",
        "Jsm_ErrorCollection",
        "Jsm_PageBean",
      ]),
    );

    const components = merged.components as Record<string, Record<string, unknown>>;
    expect(Object.keys(components.parameters ?? {})).toEqual(
      expect.arrayContaining(["PageSizeParam", "Agile_PageSizeParam", "Jsm_PageSizeParam"]),
    );
    expect(Object.keys(components.responses ?? {})).toEqual(
      expect.arrayContaining(["IssueResponse", "Agile_IssueResponse", "Jsm_IssueResponse"]),
    );

    const agileOp = (merged.paths["/rest/agile/1.0/board"] as Record<string, unknown>).get as {
      tags: string[];
      parameters: Array<{ $ref: string }>;
      responses: Record<
        string,
        { $ref?: string; content?: Record<string, { schema: { $ref: string } }> }
      >;
    };
    expect(agileOp.tags).toEqual(["[Agile] Board"]);
    expect(agileOp.parameters[0]?.$ref).toBe("#/components/parameters/Agile_PageSizeParam");
    expect(agileOp.responses["200"]?.$ref).toBe("#/components/responses/Agile_IssueResponse");
    expect(agileOp.responses["400"]?.content?.["application/json"]?.schema.$ref).toBe(
      "#/components/schemas/Agile_ErrorCollection",
    );

    const agileIssueSchema = (merged.components?.schemas?.Agile_IssueBean ?? {}) as {
      properties: {
        marker: { enum: string[] };
        assignee: { $ref: string };
        nestedField: { $ref: string };
      };
    };
    expect(agileIssueSchema.properties.marker.enum).toEqual(["agile"]);
    expect(agileIssueSchema.properties.assignee.$ref).toBe("#/components/schemas/Agile_UserBean");
    expect(agileIssueSchema.properties.nestedField.$ref).toBe(
      "#/components/schemas/Agile_IssueBean/properties/marker",
    );
  });

  it("preserves circular local $ref strings unexpanded while stripping x-atlassian-* and webhooks bloat", () => {
    const longDescription = Array.from({ length: 60 }, (_, idx) => `word${idx}`).join(" ");
    const mockCircularAdfSpec: OpenApiDocument = {
      openapi: "3.0.1",
      info: { title: "ADF Test", version: "1.0.0" },
      webhooks: {
        shouldBeRemoved: { post: {} },
      },
      paths: {
        "/rest/api/3/webhook": {
          post: {
            description: longDescription,
            "x-atlassian-connect-can-connect": true,
            "x-experimental": true,
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/WebhookContainer" },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          AdfNode: {
            type: "object",
            description: longDescription,
            properties: {
              type: { type: "string" },
              content: {
                type: "array",
                items: { $ref: "#/components/schemas/AdfNode" },
              },
            },
          },
          WebhookContainer: {
            type: "object",
            properties: {
              webhooks: {
                type: "array",
                description: "Legitimate schema property named webhooks",
                items: { type: "string" },
              },
            },
          },
        },
      },
    };

    const compacted = compactAndNamespaceSpec(mockCircularAdfSpec, {
      specId: "platform",
      schemaPrefix: "",
      tagPrefix: "[Platform]",
    });

    expect(compacted).not.toHaveProperty("webhooks");
    const serialized = JSON.stringify(compacted);
    expect(serialized).toContain("#/components/schemas/AdfNode");
    expect(serialized).not.toContain("x-atlassian-");
    expect(serialized).not.toContain("x-experimental");

    const postOp = (compacted.paths["/rest/api/3/webhook"] as Record<string, unknown>).post as {
      tags: string[];
      description: string;
    };
    expect(postOp.tags).toEqual(["[Platform]"]);
    expect(postOp.description.length).toBeLessThanOrEqual(400);
    expect(postOp.description.endsWith("...")).toBe(true);
    // Should end at a whole word boundary before "..."
    const beforeEllipsis = postOp.description.slice(0, -3);
    expect(longDescription.startsWith(beforeEllipsis)).toBe(true);
    expect(longDescription[beforeEllipsis.length]).toBe(" ");

    // Preserves a payload property literally named "webhooks" inside schema.properties
    const webhookSchema = compacted.components?.schemas?.WebhookContainer as {
      properties?: Record<string, unknown>;
    };
    expect(webhookSchema.properties).toHaveProperty("webhooks");
  });

  it("does not mutate input documents during compaction or merging", () => {
    const raw = createMockSpec({
      title: "Immutable",
      path: "/rest/agile/1.0/sprint",
      tag: "Sprint",
      issueMarker: "agile",
    });
    const snapshot = JSON.stringify(raw);

    const compacted = compactAndNamespaceSpec(raw, {
      specId: "agile",
      schemaPrefix: "Agile_",
      tagPrefix: "[Agile]",
    });
    mergeJiraSpecs([compacted]);

    expect(JSON.stringify(raw)).toBe(snapshot);
  });

  it("strips removed Jira endpoints during compaction and prunes empty paths while keeping active replacements", () => {
    const mockSpec: OpenApiDocument = {
      openapi: "3.0.1",
      info: { title: "Deprecated Filter Test", version: "1.0.0" },
      paths: {
        "/rest/api/3/search": {
          get: { tags: ["Search"], summary: "Removed GET search", deprecated: true },
          post: { tags: ["Search"], summary: "Removed POST search", deprecated: true },
        },
        "/rest/api/3/expression/eval": {
          post: { tags: ["Expressions"], summary: "Removed eval", deprecated: true },
        },
        "/rest/api/3/search/jql": {
          post: { tags: ["Search"], summary: "Active enhanced search" },
        },
        "/rest/api/3/expression/evaluate": {
          post: { tags: ["Expressions"], summary: "Active expression evaluate" },
        },
      },
    };

    const compacted = compactAndNamespaceSpec(mockSpec, {
      specId: "platform",
      schemaPrefix: "",
      tagPrefix: "[Platform]",
    });

    expect(compacted.paths).not.toHaveProperty("/rest/api/3/search");
    expect(compacted.paths).not.toHaveProperty("/rest/api/3/expression/eval");
    expect(compacted.paths).toHaveProperty("/rest/api/3/search/jql");
    expect(compacted.paths).toHaveProperty("/rest/api/3/expression/evaluate");
  });
});

describe("loadJiraSpec", () => {
  it("loads and merges platform, agile, and jsm bundled OAS3 specs with >600 endpoints", () => {
    const spec = loadJiraSpec();
    const pathEntries = Object.values(spec.paths);
    let endpointCount = 0;
    const httpMethods = new Set([
      "get",
      "put",
      "post",
      "delete",
      "options",
      "head",
      "patch",
      "trace",
    ]);

    for (const pathItem of pathEntries) {
      if (pathItem && typeof pathItem === "object") {
        for (const method of Object.keys(pathItem)) {
          if (httpMethods.has(method.toLowerCase())) {
            endpointCount += 1;
          }
        }
      }
    }

    expect(endpointCount).toBeGreaterThan(600);
    expect(spec.paths).toHaveProperty("/rest/api/3/search/jql");
    expect(spec.paths).toHaveProperty("/rest/api/3/search/approximate-count");
    expect(spec.paths).toHaveProperty("/rest/api/3/expression/evaluate");
    expect(spec.paths).toHaveProperty("/rest/api/3/expression/analyse");
    expect(spec.paths).not.toHaveProperty("/rest/api/3/search");
    expect(spec.paths).not.toHaveProperty("/rest/api/3/expression/eval");
    expect(spec.paths).toHaveProperty("/rest/agile/1.0/board");
    expect(spec.paths).toHaveProperty("/rest/agile/1.0/sprint/{sprintId}/issue");
    expect(spec.paths).toHaveProperty("/rest/servicedeskapi/servicedesk");

    const schemaNames = Object.keys(spec.components?.schemas ?? {});
    expect(schemaNames).toContain("IssueBean");
    expect(schemaNames).toContain("Agile_IssueBean");
    expect(schemaNames).toContain("Jsm_IssueBean");
  });

  it("filters loaded specs when enabledSpecs subset is specified", () => {
    const agileOnly = loadJiraSpec(["agile"]);
    expect(agileOnly.paths).toHaveProperty("/rest/agile/1.0/board");
    expect(agileOnly.paths).not.toHaveProperty("/rest/api/3/search/jql");
    expect(agileOnly.paths).not.toHaveProperty("/rest/servicedeskapi/servicedesk");
  });

  it("throws when given an unknown spec id", () => {
    expect(() => loadJiraSpec(["unknown" as JiraSpecId])).toThrow(/Unknown Jira spec/i);
  });
});
