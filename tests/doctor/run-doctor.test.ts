import { describe, expect, it, vi } from "vitest";
import { formatDoctorReport, runDoctor } from "../../src/doctor/run-doctor.js";
import type { JiraConfig } from "../../src/jira/config.js";

function createDoctorConfig(overrides: Partial<JiraConfig> = {}): JiraConfig {
  return {
    auth: {
      mode: "basic",
      baseUrl: "https://acme.atlassian.net",
      email: "ada@acme.com",
      apiToken: "super-secret-api-token",
    },
    specs: ["platform", "agile", "jsm"],
    readOnly: true,
    timeoutMs: 5_000,
    maxRetries: 0,
    version: "0.1.0",
    ...overrides,
  };
}

describe("runDoctor", () => {
  it("verifies /rest/api/3/myself, probes optional Agile/JSM checks, reports counts, and builds redacted client JSON snippets", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/rest/api/3/myself") {
        return new Response(
          JSON.stringify({
            accountId: "acc-123",
            displayName: "Ada Lovelace",
            emailAddress: "ada@acme.com",
            active: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.pathname === "/rest/agile/1.0/board") {
        return new Response(JSON.stringify({ values: [{ id: 1, name: "Core Board" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.pathname === "/rest/servicedeskapi/info") {
        return new Response(JSON.stringify({ version: "5.12.0" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not Found", { status: 404 });
    });

    const report = await runDoctor(createDoctorConfig(), fetchMock);

    expect(report.ok).toBe(true);
    expect(report.packageName).toBe("@jatkeshave/jira-codemode-mcp");
    expect(report.version).toBe("0.1.0");
    expect(report.authMode).toBe("basic");
    expect(report.origin).toBe("https://acme.atlassian.net");
    expect(report.readOnly).toBe(true);
    expect(report.user).toEqual({
      accountId: "acc-123",
      displayName: "Ada Lovelace",
      emailAddress: "ada@acme.com",
      active: true,
    });
    expect(report.totalEndpoints).toBeGreaterThan(600);
    expect(report.specs.map((spec) => spec.id)).toEqual(["platform", "agile", "jsm"]);
    expect(report.checks.agile?.available).toBe(true);
    expect(report.checks.jsm?.available).toBe(true);

    const formatted = formatDoctorReport(report);
    expect(formatted).toContain("Package:     @jatkeshave/jira-codemode-mcp@0.1.0");
    expect(formatted).toContain("Ada Lovelace");
    expect(formatted).toContain("ada@acme.com");
    expect(formatted).toContain("read-only");
    expect(formatted).not.toContain("super-secret-api-token");
    expect(formatted).toContain("npx");
    expect(formatted).toContain("pnx");

    const claudeNpx = JSON.parse(report.snippets.npx.claudeDesktop) as {
      mcpServers: { jira: { command: string; args: string[]; env: Record<string, string> } };
    };
    expect(claudeNpx.mcpServers.jira.command).toBe("npx");
    expect(claudeNpx.mcpServers.jira.args).toContain("@jatkeshave/jira-codemode-mcp");
    expect(claudeNpx.mcpServers.jira.args).toContain("--read-only");
    expect(claudeNpx.mcpServers.jira.env.JIRA_API_TOKEN).not.toBe("super-secret-api-token");

    const vscodePnx = JSON.parse(report.snippets.pnx.vscode) as {
      servers: {
        jira: { type: string; command: string; args: string[]; env: Record<string, string> };
      };
    };
    expect(vscodePnx.servers.jira.type).toBe("stdio");
    expect(vscodePnx.servers.jira.command).toBe("pnx");
    expect(vscodePnx.servers.jira.args[0]).toBe("@jatkeshave/jira-codemode-mcp");

    expect(() => JSON.parse(report.snippets.npx.cursor)).not.toThrow();
    expect(() => JSON.parse(report.snippets.npx.antigravity)).not.toThrow();
    expect(() => JSON.parse(report.snippets.pnx.claudeDesktop)).not.toThrow();
    expect(() => JSON.parse(report.snippets.pnx.cursor)).not.toThrow();
    expect(() => JSON.parse(report.snippets.pnx.antigravity)).not.toThrow();
  });

  it("does not fail when optional Agile or JSM probes return 403/404 for Jira Core only sites", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/rest/api/3/myself")) {
        return new Response(
          JSON.stringify({
            accountId: "core-user",
            displayName: "Core User",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ errorMessages: ["Product not licensed"] }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    });

    const report = await runDoctor(
      createDoctorConfig({
        auth: { mode: "oauth", cloudId: "cloud-99", accessToken: "oauth-secret" },
        readOnly: false,
      }),
      fetchMock,
    );

    expect(report.ok).toBe(true);
    expect(report.origin).toBe("https://api.atlassian.com/ex/jira/cloud-99");
    expect(report.user.displayName).toBe("Core User");
    expect(report.checks.agile?.available).toBe(false);
    expect(report.checks.agile?.status).toBe(403);
    expect(report.checks.jsm?.available).toBe(false);
    expect(report.checks.jsm?.status).toBe(403);
    expect(formatDoctorReport(report)).not.toContain("oauth-secret");
  });

  it("supports PAT auth snippets without leaking JIRA_PAT", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ accountId: "pat-1", displayName: "PAT User" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const report = await runDoctor(
      createDoctorConfig({
        auth: { mode: "pat", baseUrl: "https://jira.example.com", pat: "secret-pat-value" },
        specs: ["platform"],
      }),
      fetchMock,
    );

    expect(report.checks.agile).toBeUndefined();
    expect(report.checks.jsm).toBeUndefined();
    const formatted = formatDoctorReport(report);
    expect(formatted).not.toContain("secret-pat-value");
    expect(formatted).toContain("skipped (spec disabled)");
  });

  it("throws when /rest/api/3/myself fails with 401 Unauthorized", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ errorMessages: ["Unauthorized"] }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });

    await expect(runDoctor(createDoctorConfig(), fetchMock)).rejects.toThrow(/401|Unauthorized/i);
  });
});
