import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CLI_BIN_NAME, PACKAGE_NAME } from "../src/identity.js";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const REQUIRED_TARBALL_FILES = [
  "package/dist/cli.js",
  "package/dist/sandbox-runner.js",
  "package/dist/specs/jira-platform-v3.min.json",
  "package/dist/specs/jira-agile-v3.min.json",
  "package/dist/specs/jira-jsm-v3.min.json",
  "package/server.json",
];

interface RunnerCommand {
  label: string;
  command: string;
  baseArgs: string[];
}

function commandExists(command: string): boolean {
  const probe = spawnSync(command, ["--version"], {
    stdio: "ignore",
    shell: process.platform === "win32",
  });
  return probe.status === 0;
}

function getPnpmCommand(): string {
  return process.platform === "win32" ? "pnpm.cmd" : "pnpm";
}

function getNpxCommand(): string {
  return process.platform === "win32" ? "npx.cmd" : "npx";
}

function resolveRunners(tarballPath: string): RunnerCommand[] {
  const pnxAvailable = commandExists(process.platform === "win32" ? "pnx.cmd" : "pnx");
  const pnxCmd = pnxAvailable
    ? {
        label: "pnx",
        command: process.platform === "win32" ? "pnx.cmd" : "pnx",
        baseArgs: [`--package=${tarballPath}`, CLI_BIN_NAME],
      }
    : {
        label: "pnpm dlx",
        command: getPnpmCommand(),
        baseArgs: ["dlx", `--package=${tarballPath}`, CLI_BIN_NAME],
      };

  return [
    {
      label: "npx",
      command: getNpxCommand(),
      baseArgs: ["--yes", `--package=${tarballPath}`, CLI_BIN_NAME],
    },
    pnxCmd,
  ];
}

function buildAndPackTarball(packDir: string): string {
  const pnpmCmd = getPnpmCommand();
  console.error("Building package before packing...");
  execFileSync(pnpmCmd, ["run", "build"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  console.error(`Packing tarball into ${packDir}...`);
  const packOutput = execFileSync(pnpmCmd, ["pack", "--pack-destination", packDir], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });

  const tgzLine = packOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.endsWith(".tgz"));
  if (!tgzLine) {
    throw new Error(
      `Unable to determine packed tarball path from pnpm pack output:\n${packOutput}`,
    );
  }
  return resolve(REPO_ROOT, tgzLine);
}

interface PackedPackageManifest {
  name?: unknown;
  version?: unknown;
  mcpName?: unknown;
  publishConfig?: { access?: unknown } | null;
  bin?: unknown;
}

interface PackedServerManifest {
  name?: unknown;
  version?: unknown;
  packages?: Array<{ identifier?: unknown; version?: unknown } | null | undefined>;
}

function assertPackedManifestParity(
  packedPkg: PackedPackageManifest,
  packedServer: PackedServerManifest,
): { name: string; version: string } {
  if (typeof packedPkg.name !== "string" || packedPkg.name !== PACKAGE_NAME) {
    throw new Error(
      `Packed package.json#name mismatch: expected "${PACKAGE_NAME}", got ${JSON.stringify(packedPkg.name)}`,
    );
  }
  if (typeof packedPkg.version !== "string" || packedPkg.version.length === 0) {
    throw new Error(
      `Packed package.json#version must be a non-empty string, got ${JSON.stringify(packedPkg.version)}`,
    );
  }
  if (typeof packedPkg.mcpName !== "string" || packedPkg.mcpName.length === 0) {
    throw new Error(
      `Packed package.json#mcpName must be a non-empty string, got ${JSON.stringify(packedPkg.mcpName)}`,
    );
  }
  if (packedPkg.publishConfig?.access !== "public") {
    throw new Error(
      `Packed package.json#publishConfig.access must be "public", got ${JSON.stringify(packedPkg.publishConfig?.access)}`,
    );
  }

  const unscopedSuffix = packedPkg.name.includes("/")
    ? packedPkg.name.slice(packedPkg.name.indexOf("/") + 1)
    : packedPkg.name;
  if (unscopedSuffix !== CLI_BIN_NAME) {
    throw new Error(
      `Unscoped suffix "${unscopedSuffix}" does not match CLI_BIN_NAME "${CLI_BIN_NAME}"`,
    );
  }

  if (packedPkg.bin === null || typeof packedPkg.bin !== "object" || Array.isArray(packedPkg.bin)) {
    throw new Error(
      `Packed package.json#bin must be a plain object, got ${JSON.stringify(packedPkg.bin)}`,
    );
  }
  const binRecord = packedPkg.bin as Record<string, unknown>;
  if (!Object.hasOwn(binRecord, unscopedSuffix) || binRecord[unscopedSuffix] !== "./dist/cli.js") {
    throw new Error(
      `Packed package.json#bin["${unscopedSuffix}"] must equal "./dist/cli.js", got ${JSON.stringify(binRecord[unscopedSuffix])}`,
    );
  }

  const serverPkg = packedServer.packages?.[0];
  if (!serverPkg || typeof serverPkg !== "object") {
    throw new Error("Packed server.json#packages[0] must be a non-null object");
  }
  if (packedPkg.name !== serverPkg.identifier) {
    throw new Error(
      `Manifest mismatch: package.json#name ("${packedPkg.name}") !== server.json#packages[0].identifier (${JSON.stringify(serverPkg.identifier)})`,
    );
  }
  if (packedPkg.mcpName !== packedServer.name) {
    throw new Error(
      `Manifest mismatch: package.json#mcpName ("${packedPkg.mcpName}") !== server.json#name (${JSON.stringify(packedServer.name)})`,
    );
  }
  if (packedPkg.version !== packedServer.version || packedPkg.version !== serverPkg.version) {
    throw new Error(
      `Version mismatch across manifests: package.json="${packedPkg.version}", server.json=${JSON.stringify(packedServer.version)}, packages[0]=${JSON.stringify(serverPkg.version)}`,
    );
  }

  return { name: packedPkg.name, version: packedPkg.version };
}

function verifyTarballContents(tarballPath: string): { name: string; version: string } {
  const listRaw = execFileSync("tar", ["-ztf", tarballPath], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const entries = listRaw
    .split(/\r?\n/)
    .map((entry) => entry.trim().replace(/^\.\//, ""))
    .filter((entry) => entry.length > 0);

  for (const entry of entries) {
    if (
      /(^|\/)\.env($|\.)/.test(entry) ||
      /(^|\/)\.dev\.vars$/.test(entry) ||
      /(^|\/)\.npmrc$/.test(entry)
    ) {
      throw new Error(`Security violation: forbidden secret file "${entry}" found inside tarball`);
    }
  }

  const entrySet = new Set(entries);
  for (const required of REQUIRED_TARBALL_FILES) {
    if (!entrySet.has(required)) {
      throw new Error(`Missing required tarball file "${required}"`);
    }
  }

  const packedPkgRaw = execFileSync("tar", ["-xOzf", tarballPath, "package/package.json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (packedPkgRaw.includes("catalog:")) {
    throw new Error("Packed package.json still contains unexpanded catalog: references");
  }

  const packedServerRaw = execFileSync("tar", ["-xOzf", tarballPath, "package/server.json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const packedPkg = JSON.parse(packedPkgRaw) as PackedPackageManifest;
  const packedServer = JSON.parse(packedServerRaw) as PackedServerManifest;
  const packed = assertPackedManifestParity(packedPkg, packedServer);

  console.error(
    `Tarball verified (${entries.length} entries, zero secret env files, ${packed.name}@${packed.version}).`,
  );
  return packed;
}

function createZeroJiraEnv(npmCacheDir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("JIRA_")) {
      env[key] = value;
    }
  }
  env.npm_config_cache = npmCacheDir;
  return env;
}

function assertVersionCommand(
  runner: RunnerCommand,
  cleanCwd: string,
  expectedVersion: string,
  env: Record<string, string>,
): void {
  const result = spawnSync(runner.command, [...runner.baseArgs, "--version"], {
    cwd: cleanCwd,
    env,
    encoding: "utf8",
    shell: process.platform === "win32",
  });

  if (result.status !== 0) {
    throw new Error(
      `${runner.label} --version failed (exit ${result.status ?? "null"}): ${result.stderr || result.error?.message || ""}`,
    );
  }

  const actualVersion = result.stdout.trim();
  if (actualVersion !== expectedVersion) {
    throw new Error(
      `${runner.label} --version stdout mismatch: expected "${expectedVersion}", got "${actualVersion}"`,
    );
  }
  console.error(`${runner.label} --version passed (${actualVersion}).`);
}

async function assertMcpStdioRoundTrip(
  runner: RunnerCommand,
  cleanCwd: string,
  baseEnv: Record<string, string>,
  expected: { name: string; version: string },
): Promise<void> {
  const transportErrors: string[] = [];
  const stderrChunks: string[] = [];

  const transport = new StdioClientTransport({
    command: runner.command,
    args: runner.baseArgs,
    cwd: cleanCwd,
    stderr: "pipe",
    env: {
      ...baseEnv,
      JIRA_BASE_URL: "https://example.atlassian.net",
      JIRA_EMAIL: "smoke@example.com",
      JIRA_API_TOKEN: "smoke-test-token",
    },
  });

  transport.onerror = (error) => {
    transportErrors.push(error.message);
  };
  transport.stderr?.on("data", (chunk: Buffer) => {
    stderrChunks.push(chunk.toString("utf8"));
  });

  const client = new Client({ name: "smoke-pack-client", version: "1.0.0" });

  try {
    await client.connect(transport);

    const serverInfo = client.getServerVersion();
    if (serverInfo?.name !== expected.name || serverInfo?.version !== expected.version) {
      throw new Error(
        `${runner.label} serverInfo mismatch: expected ${expected.name}@${expected.version}, got ${JSON.stringify(serverInfo)}`,
      );
    }

    const { tools } = await client.listTools();
    const toolNames = tools.map((tool) => tool.name);
    if (toolNames.length !== 2 || toolNames[0] !== "search" || toolNames[1] !== "execute") {
      throw new Error(`${runner.label} tools/list mismatch: ${JSON.stringify(toolNames)}`);
    }

    const searchResult = await client.callTool({
      name: "search",
      arguments: {
        code: `async () => {
          const spec = await codemode.spec();
          return {
            hasSearchJql: Boolean(spec.paths["/rest/api/3/search/jql"]?.post),
            hasAgileBoard: Boolean(spec.paths["/rest/agile/1.0/board"]?.get),
            hasJsmDesk: Boolean(spec.paths["/rest/servicedeskapi/servicedesk"]?.get),
            pathCount: Object.keys(spec.paths).length,
          };
        }`,
      },
    });

    if (searchResult.isError) {
      throw new Error(
        `${runner.label} search tool returned error: ${JSON.stringify(searchResult)}`,
      );
    }

    const textBlock = (
      searchResult.content as Array<{ type?: string; text?: string }> | undefined
    )?.find((item) => item.type === "text" && typeof item.text === "string");
    if (!textBlock?.text) {
      throw new Error(`${runner.label} search tool returned no text output`);
    }

    const parsed = JSON.parse(textBlock.text) as {
      hasSearchJql?: boolean;
      hasAgileBoard?: boolean;
      hasJsmDesk?: boolean;
      pathCount?: number;
    };

    if (
      !parsed.hasSearchJql ||
      !parsed.hasAgileBoard ||
      !parsed.hasJsmDesk ||
      (parsed.pathCount ?? 0) <= 500
    ) {
      throw new Error(`${runner.label} search output failed assertions: ${JSON.stringify(parsed)}`);
    }

    if (transportErrors.length > 0) {
      throw new Error(
        `${runner.label} stdout/JSON-RPC transport errors: ${transportErrors.join("; ")}`,
      );
    }

    console.error(
      `${runner.label} stdio MCP E2E passed (paths=${parsed.pathCount}, stderr=${stderrChunks.length} chunks).`,
    );
  } finally {
    await client.close().catch(() => undefined);
    await transport.close().catch(() => undefined);
  }
}

async function main(): Promise<void> {
  const tmpRoot = mkdtempSync(join(tmpdir(), "jira-mcp-smoke-pack-"));
  const packDir = join(tmpRoot, "pack");
  const cleanCwd = join(tmpRoot, "clean-cwd");
  const npmCacheDir = join(tmpRoot, "npm-cache");

  mkdirSync(packDir, { recursive: true });
  mkdirSync(cleanCwd, { recursive: true });
  mkdirSync(npmCacheDir, { recursive: true });

  try {
    const tarballPath = buildAndPackTarball(packDir);
    const packed = verifyTarballContents(tarballPath);

    const zeroEnv = createZeroJiraEnv(npmCacheDir);
    const runners = resolveRunners(tarballPath);

    for (const runner of runners) {
      assertVersionCommand(runner, cleanCwd, packed.version, zeroEnv);
      await assertMcpStdioRoundTrip(runner, cleanCwd, zeroEnv, packed);
    }

    console.error("Packed tarball smoke verification passed for all runners.");
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(
    `smoke-pack failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
  process.exitCode = 1;
});
