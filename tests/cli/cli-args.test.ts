import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCliArgs, resolvePackageVersion, runCli, startHttpMcpServer } from "../../src/cli.js";

describe("parseCliArgs", () => {
  it("returns expected defaults when no flags are provided", () => {
    expect(parseCliArgs([])).toEqual({
      transport: "stdio",
      port: 3000,
      specs: undefined,
      readOnly: false,
      envFile: undefined,
      doctor: false,
      version: false,
      help: false,
    });
  });

  it("parses space-separated and equals-separated CLI flags", () => {
    expect(
      parseCliArgs([
        "--transport",
        "http",
        "--port",
        "8787",
        "--specs",
        "platform, agile",
        "--read-only",
        "--env-file",
        "/tmp/jira.env",
        "--doctor",
      ]),
    ).toEqual({
      transport: "http",
      port: 8787,
      specs: ["platform", "agile"],
      readOnly: true,
      envFile: "/tmp/jira.env",
      doctor: true,
      version: false,
      help: false,
    });

    expect(
      parseCliArgs([
        "--transport=http",
        "--port=4321",
        "--specs=jsm",
        "--env-file=.env.local",
        "-v",
        "-h",
      ]),
    ).toEqual({
      transport: "http",
      port: 4321,
      specs: ["jsm"],
      readOnly: false,
      envFile: ".env.local",
      doctor: false,
      version: true,
      help: true,
    });
  });

  it("rejects invalid transports, ports, specs, missing values, and unknown flags", () => {
    expect(() => parseCliArgs(["--transport", "sse"])).toThrow(/transport/i);
    expect(() => parseCliArgs(["--port", "abc"])).toThrow(/port/i);
    expect(() => parseCliArgs(["--port", "70000"])).toThrow(/port/i);
    expect(() => parseCliArgs(["--specs", "platform,invalid"])).toThrow(/spec/i);
    expect(() => parseCliArgs(["--specs", ""])).toThrow(/spec/i);
    expect(() => parseCliArgs(["--env-file"])).toThrow(/--env-file/i);
    expect(() => parseCliArgs(["--unknown-flag"])).toThrow(/unknown/i);
  });
});

describe("runCli", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.unstubAllEnvs();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("prints version and help with zero Jira credentials configured", async () => {
    const emptyEnv: NodeJS.ProcessEnv = {};
    const outChunks: string[] = [];
    const errChunks: string[] = [];

    const versionExit = await runCli(["--version"], {
      env: emptyEnv,
      stdout: (text) => outChunks.push(text),
      stderr: (text) => errChunks.push(text),
    });

    expect(versionExit).toBe(0);
    expect(outChunks.join("").trim()).toBe(resolvePackageVersion());
    expect(errChunks).toEqual([]);

    outChunks.length = 0;
    const helpExit = await runCli(["--help"], {
      env: emptyEnv,
      stdout: (text) => outChunks.push(text),
      stderr: (text) => errChunks.push(text),
    });

    expect(helpExit).toBe(0);
    const helpText = outChunks.join("");
    expect(helpText).toContain("@jatkeshave/jira-codemode-mcp");
    expect(helpText).toContain("jira-codemode-mcp");
    expect(helpText).toContain("--transport");
    expect(helpText).toContain("--doctor");
    expect(helpText).toContain("--read-only");
    expect(helpText).toContain("--env-file");
    expect(errChunks).toEqual([]);
  });

  it("loads --env-file before parseJiraConfig during --doctor and writes diagnostics cleanly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jira-cli-env-"));
    tempDirs.push(dir);
    const envPath = join(dir, "custom.env");
    writeFileSync(
      envPath,
      [
        "JIRA_BASE_URL=https://acme.atlassian.net",
        "JIRA_EMAIL=cli@acme.com",
        "JIRA_API_TOKEN=cli-secret-token",
        "JIRA_READ_ONLY=true",
      ].join("\n"),
      "utf8",
    );

    const scopedEnv: NodeJS.ProcessEnv = {};
    const outChunks: string[] = [];
    const errChunks: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/rest/api/3/myself") {
        return new Response(
          JSON.stringify({
            accountId: "cli-1",
            displayName: "CLI Tester",
            emailAddress: "cli@acme.com",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ values: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const exitCode = await runCli(["--env-file", envPath, "--doctor"], {
      env: scopedEnv,
      loadEnv: (filePath) => {
        if (filePath === envPath) {
          scopedEnv.JIRA_BASE_URL = "https://acme.atlassian.net";
          scopedEnv.JIRA_EMAIL = "cli@acme.com";
          scopedEnv.JIRA_API_TOKEN = "cli-secret-token";
          scopedEnv.JIRA_READ_ONLY = "true";
          return true;
        }
        return false;
      },
      fetchImpl: fetchMock,
      stdout: (text) => outChunks.push(text),
      stderr: (text) => errChunks.push(text),
    });

    expect(exitCode).toBe(0);
    const output = outChunks.join("");
    expect(output).toContain("CLI Tester");
    expect(output).toContain("read-only");
    expect(output).not.toContain("cli-secret-token");
    expect(errChunks).toEqual([]);
  });

  it("serves MCP over Streamable HTTP on 127.0.0.1 with /health and /mcp", async () => {
    const serverHandle = await startHttpMcpServer(
      {
        auth: {
          mode: "basic",
          baseUrl: "https://acme.atlassian.net",
          email: "bot@acme.com",
          apiToken: "tok",
        },
        specs: ["platform"],
        readOnly: true,
        timeoutMs: 5_000,
        maxRetries: 0,
        version: "0.1.0",
      },
      0,
      {
        logStderr: () => undefined,
      },
    );

    try {
      const healthRes = await fetch(`http://127.0.0.1:${serverHandle.port}/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toMatchObject({
        ok: true,
        name: "@jatkeshave/jira-codemode-mcp",
      });

      const client = new Client({ name: "http-test-client", version: "1.0.0" });
      const transport = new StreamableHTTPClientTransport(
        new URL(`http://127.0.0.1:${serverHandle.port}/mcp`),
      );
      await client.connect(transport);

      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(["search", "execute"]);

      const notFoundRes = await fetch(`http://127.0.0.1:${serverHandle.port}/unknown`);
      expect(notFoundRes.status).toBe(404);

      const badSessionRes = await fetch(`http://127.0.0.1:${serverHandle.port}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "mcp-session-id": "nonexistent-session",
        },
        body: "{}",
      });
      expect(badSessionRes.status).toBe(404);

      const rawBadUrlResponse = await new Promise<string>((resolveRaw, rejectRaw) => {
        const socket = createConnection({ host: "127.0.0.1", port: serverHandle.port }, () => {
          socket.write(
            "GET http://[invalid HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
          );
        });
        let raw = "";
        socket.setEncoding("utf8");
        socket.on("data", (chunk) => {
          raw += chunk;
        });
        socket.on("end", () => resolveRaw(raw));
        socket.on("error", rejectRaw);
      });
      expect(rawBadUrlResponse).toContain("400");
      expect(rawBadUrlResponse).toContain("Bad Request");

      const stillHealthyRes = await fetch(`http://127.0.0.1:${serverHandle.port}/health`);
      expect(stillHealthyRes.status).toBe(200);

      await transport.terminateSession();
      await client.close();
    } finally {
      await serverHandle.close();
    }
  });

  it("honors JIRA_READ_ONLY from env when --read-only is omitted and overrides it when --read-only is passed", async () => {
    let observedReadOnly: boolean | undefined;
    const exitA = await runCli([], {
      env: {
        JIRA_BASE_URL: "https://acme.atlassian.net",
        JIRA_PAT: "pat-secret",
        JIRA_READ_ONLY: "true",
      },
      loadEnv: () => false,
      runStdioServer: async (cfg) => {
        observedReadOnly = cfg.readOnly;
      },
      stdout: () => {
        throw new Error("stdout must remain untouched in stdio mode");
      },
    });
    expect(exitA).toBe(0);
    expect(observedReadOnly).toBe(true);

    let observedOverride: boolean | undefined;
    const exitB = await runCli(["--read-only", "--specs", "agile"], {
      env: {
        JIRA_BASE_URL: "https://acme.atlassian.net",
        JIRA_PAT: "pat-secret",
        JIRA_READ_ONLY: "false",
      },
      loadEnv: () => false,
      runStdioServer: async (cfg) => {
        observedOverride = cfg.readOnly;
      },
      stdout: () => {
        throw new Error("stdout must remain untouched in stdio mode");
      },
    });
    expect(exitB).toBe(0);
    expect(observedOverride).toBe(true);
  });

  it("returns exit code 1 with diagnostic error on stderr when config is invalid", async () => {
    const errChunks: string[] = [];
    const exitCode = await runCli([], {
      env: {},
      loadEnv: () => false,
      stderr: (text) => errChunks.push(text),
    });

    expect(exitCode).toBe(1);
    expect(errChunks.join("\n")).toMatch(/Configuration error/i);
  });
});
