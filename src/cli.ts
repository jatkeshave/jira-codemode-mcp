#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { formatDoctorReport, runDoctor } from "./doctor/run-doctor.js";
import { NodeSandboxExecutor } from "./executors/node-sandbox-executor.js";
import { CLI_BIN_NAME, PACKAGE_NAME } from "./identity.js";
import {
  type JiraConfig,
  type JiraSpecId,
  loadEnvIfPresent,
  parseJiraConfig,
} from "./jira/config.js";
import { createJiraMcpServer } from "./server/create-server.js";

export type CliTransport = "stdio" | "http";

export interface CliOptions {
  transport: CliTransport;
  port: number;
  specs?: JiraSpecId[];
  readOnly: boolean;
  envFile?: string;
  doctor: boolean;
  version: boolean;
  help: boolean;
}

export interface CliRuntimeDeps {
  env?: NodeJS.ProcessEnv;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  loadEnv?: (envFilePath?: string) => boolean;
  fetchImpl?: typeof fetch;
  runStdioServer?: (config: JiraConfig, fetchImpl?: typeof fetch) => Promise<void>;
  runHttpServer?: (
    config: JiraConfig,
    port: number,
    fetchImpl?: typeof fetch,
  ) => Promise<{ port: number; close: () => Promise<void> }>;
  waitForShutdown?: () => Promise<void>;
}

const VALID_SPECS = new Set<JiraSpecId>(["platform", "agile", "jsm"]);
const DEFAULT_PORT = 3000;

/**
 * Resolve the package version from package.json relative to the running entrypoint.
 */
export function resolvePackageVersion(): string {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(moduleDir, "../package.json"),
    resolve(moduleDir, "../../package.json"),
  ];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue;
    }
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { version?: unknown };
      if (typeof parsed.version === "string" && parsed.version.length > 0) {
        return parsed.version;
      }
    } catch {
      // Ignore malformed candidate and fall through to next candidate.
    }
  }

  return "0.1.0";
}

function readFlagValue(argv: readonly string[], index: number, flag: string): [string, number] {
  const arg = argv[index] ?? "";
  const eqIndex = arg.indexOf("=");
  if (eqIndex !== -1) {
    return [arg.slice(eqIndex + 1), index];
  }
  const next = argv[index + 1];
  if (next === undefined || next.startsWith("-")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return [next, index + 1];
}

function parsePortValue(raw: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Invalid --port "${raw}". Expected an integer between 0 and 65535.`);
  }
  const port = Number(raw.trim());
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid --port "${raw}". Expected an integer between 0 and 65535.`);
  }
  return port;
}

function parseSpecsValue(raw: string): JiraSpecId[] {
  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    throw new Error(
      "Invalid --specs value. Expected comma-separated values: platform, agile, jsm.",
    );
  }

  const result: JiraSpecId[] = [];
  for (const part of parts) {
    if (!VALID_SPECS.has(part as JiraSpecId)) {
      throw new Error(
        `Unknown Jira spec "${part}" in --specs. Valid values: platform, agile, jsm.`,
      );
    }
    const specId = part as JiraSpecId;
    if (!result.includes(specId)) {
      result.push(specId);
    }
  }
  return result;
}

function parseTransportValue(raw: string): CliTransport {
  if (raw === "stdio" || raw === "http") {
    return raw;
  }
  throw new Error(`Invalid --transport "${raw}". Expected "stdio" or "http".`);
}

/**
 * Parse CLI arguments for `jira-codemode-mcp`.
 */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    transport: "stdio",
    port: DEFAULT_PORT,
    readOnly: false,
    doctor: false,
    version: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? "";
    const flag = token.includes("=") ? token.slice(0, token.indexOf("=")) : token;

    switch (flag) {
      case "--transport": {
        const [val, nextIdx] = readFlagValue(argv, i, flag);
        options.transport = parseTransportValue(val);
        i = nextIdx;
        break;
      }
      case "--port": {
        const [val, nextIdx] = readFlagValue(argv, i, flag);
        options.port = parsePortValue(val);
        i = nextIdx;
        break;
      }
      case "--specs": {
        const [val, nextIdx] = readFlagValue(argv, i, flag);
        options.specs = parseSpecsValue(val);
        i = nextIdx;
        break;
      }
      case "--env-file": {
        const [val, nextIdx] = readFlagValue(argv, i, flag);
        if (val.trim().length === 0) {
          throw new Error("Missing value for --env-file");
        }
        options.envFile = val;
        i = nextIdx;
        break;
      }
      case "--read-only":
        options.readOnly = true;
        break;
      case "--doctor":
        options.doctor = true;
        break;
      case "--version":
      case "-v":
        options.version = true;
        break;
      case "--help":
      case "-h":
        options.help = true;
        break;
      default:
        throw new Error(`Unknown CLI flag "${token}". Run with --help to see supported options.`);
    }
  }

  return options;
}

/**
 * Format CLI usage documentation.
 */
export function formatHelpText(): string {
  return [
    `${PACKAGE_NAME} - Jira Cloud OAS3 MCP server powered by Cloudflare Code Mode`,
    "",
    "Usage:",
    `  npx -y ${PACKAGE_NAME} [options]`,
    `  pnx ${PACKAGE_NAME} [options]`,
    `  ${CLI_BIN_NAME} [options]`,
    "",
    "Options:",
    "  --transport <stdio|http>   MCP transport mode (default: stdio)",
    "  --port <number>            Port for HTTP mode on 127.0.0.1 (default: 3000)",
    "  --specs <list>             Comma-separated specs: platform,agile,jsm",
    "  --read-only                Block mutating HTTP methods (allows safe JQL POST)",
    "  --env-file <path>          Load environment variables from file if present",
    "  --doctor                   Test live Jira auth and print client JSON snippets",
    "  --version, -v              Print package version and exit",
    "  --help, -h                 Print help message and exit",
  ].join("\n");
}

function sendJsonResponse(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

function extractSessionHeader(req: IncomingMessage): string | undefined {
  const raw = req.headers["mcp-session-id"];
  if (typeof raw === "string" && raw.length > 0) {
    return raw;
  }
  if (Array.isArray(raw) && typeof raw[0] === "string" && raw[0].length > 0) {
    return raw[0];
  }
  return undefined;
}

interface HttpSessionEntry {
  server: ReturnType<typeof createJiraMcpServer>;
  transport: StreamableHTTPServerTransport;
}

/**
 * Start the Streamable HTTP MCP server bound to 127.0.0.1.
 */
export async function startHttpMcpServer(
  config: JiraConfig,
  port: number,
  options: { fetchImpl?: typeof fetch; logStderr?: (msg: string) => void } = {},
): Promise<{ port: number; close: () => Promise<void> }> {
  const executor = new NodeSandboxExecutor({ timeoutMs: config.timeoutMs });
  const sessions = new Map<string, HttpSessionEntry>();
  const logStderr = options.logStderr ?? ((msg: string) => console.error(msg));

  const handleMcpRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const sessionId = extractSessionHeader(req);
    if (sessionId) {
      const existing = sessions.get(sessionId);
      if (!existing) {
        sendJsonResponse(res, 404, {
          jsonrpc: "2.0",
          error: { code: -32001, message: "Session not found" },
          id: null,
        });
        return;
      }
      await existing.transport.handleRequest(req, res);
      return;
    }

    if (req.method !== "POST") {
      sendJsonResponse(res, 400, {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Bad Request: Missing Mcp-Session-Id header" },
        id: null,
      });
      return;
    }

    const server = createJiraMcpServer(config, executor, options.fetchImpl);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (initializedId) => {
        sessions.set(initializedId, { server, transport });
      },
      onsessionclosed: (closedId) => {
        sessions.delete(closedId);
      },
    });

    transport.onclose = () => {
      if (transport.sessionId) {
        sessions.delete(transport.sessionId);
      }
      void server.close();
    };

    await server.connect(transport);
    await transport.handleRequest(req, res);

    if (!transport.sessionId) {
      await transport.close();
      await server.close();
    }
  };

  const httpServer = createServer((req, res) => {
    let requestUrl: URL;
    try {
      requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      sendJsonResponse(res, 400, { error: "Bad Request" });
      return;
    }

    if (requestUrl.pathname === "/health" && req.method === "GET") {
      sendJsonResponse(res, 200, {
        ok: true,
        name: PACKAGE_NAME,
        version: config.version,
        readOnly: config.readOnly,
        specs: config.specs,
      });
      return;
    }

    if (requestUrl.pathname === "/mcp") {
      void handleMcpRequest(req, res).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        logStderr(`HTTP MCP handler error: ${message}`);
        if (!res.headersSent) {
          sendJsonResponse(res, 500, {
            jsonrpc: "2.0",
            error: { code: -32603, message: "Internal server error" },
            id: null,
          });
        }
      });
      return;
    }

    sendJsonResponse(res, 404, { error: "Not Found" });
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    httpServer.once("error", rejectListen);
    httpServer.listen(port, "127.0.0.1", () => {
      httpServer.off("error", rejectListen);
      resolveListen();
    });
  });

  const address = httpServer.address();
  const boundPort = typeof address === "object" && address !== null ? address.port : port;
  logStderr(`${PACKAGE_NAME} listening on http://127.0.0.1:${boundPort}/mcp`);

  return {
    port: boundPort,
    close: async () => {
      for (const entry of [...sessions.values()]) {
        await entry.transport.close();
        await entry.server.close();
      }
      sessions.clear();
      await new Promise<void>((resolveClose, rejectClose) => {
        httpServer.close((err) => {
          if (err) {
            rejectClose(err);
            return;
          }
          resolveClose();
        });
      });
    },
  };
}

function waitForProcessShutdown(): Promise<void> {
  return new Promise((resolveWait) => {
    const onSignal = (): void => {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      resolveWait();
    };
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
  });
}

async function startStdioMcpServer(config: JiraConfig, fetchImpl?: typeof fetch): Promise<void> {
  const executor = new NodeSandboxExecutor({ timeoutMs: config.timeoutMs });
  const server = createJiraMcpServer(config, executor, fetchImpl);
  const transport = new StdioServerTransport();

  await server.connect(transport);
  console.error(
    `${PACKAGE_NAME} ready on stdio (specs=${config.specs.join(",")}, readOnly=${config.readOnly})`,
  );

  await new Promise<void>((resolveDone) => {
    const cleanup = (): void => {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      void server.close().finally(resolveDone);
    };
    const onSignal = (): void => cleanup();

    transport.onclose = () => resolveDone();
    process.stdin.once("end", () => cleanup());
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
  });
}

/**
 * Execute the CLI with parsed flags and return a process exit code.
 */
export async function runCli(argv: readonly string[], deps: CliRuntimeDeps = {}): Promise<number> {
  const stdout = deps.stdout ?? ((text: string) => process.stdout.write(text));
  const stderr = deps.stderr ?? ((text: string) => console.error(text));
  const env = deps.env ?? process.env;
  const loadEnv = deps.loadEnv ?? loadEnvIfPresent;

  let cliOpts: CliOptions;
  try {
    cliOpts = parseCliArgs(argv);
  } catch (error: unknown) {
    stderr(`Error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  const version = resolvePackageVersion();
  if (cliOpts.help) {
    stdout(`${formatHelpText()}\n`);
    return 0;
  }
  if (cliOpts.version) {
    stdout(`${version}\n`);
    return 0;
  }

  loadEnv(cliOpts.envFile);

  let config: JiraConfig;
  try {
    config = parseJiraConfig(env, {
      ...(cliOpts.specs !== undefined ? { specs: cliOpts.specs } : {}),
      ...(cliOpts.readOnly ? { readOnly: true } : {}),
      version,
    });
  } catch (error: unknown) {
    stderr(`Configuration error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  if (cliOpts.doctor) {
    try {
      const report = await runDoctor(config, deps.fetchImpl);
      stdout(`${formatDoctorReport(report)}\n`);
      return 0;
    } catch (error: unknown) {
      stderr(`Doctor check failed: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
  }

  if (cliOpts.transport === "http") {
    const runHttp =
      deps.runHttpServer ??
      ((cfg, port, fetchImpl) =>
        startHttpMcpServer(cfg, port, {
          fetchImpl,
          logStderr: stderr,
        }));
    const handle = await runHttp(config, cliOpts.port, deps.fetchImpl);
    const waitShutdown = deps.waitForShutdown ?? waitForProcessShutdown;
    await waitShutdown();
    await handle.close();
    return 0;
  }

  const runStdio = deps.runStdioServer ?? startStdioMcpServer;
  await runStdio(config, deps.fetchImpl);
  return 0;
}

function isExecutedDirectly(): boolean {
  const entryArg = process.argv[1];
  if (!entryArg) {
    return false;
  }
  try {
    return realpathSync(entryArg) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  runCli(process.argv.slice(2))
    .then((exitCode) => {
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    })
    .catch((error: unknown) => {
      console.error(`Fatal error: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    });
}
