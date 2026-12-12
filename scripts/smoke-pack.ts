import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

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
        baseArgs: [`--package=${tarballPath}`, "jira-codemode-mcp"],
      }
    : {
        label: "pnpm dlx",
        command: getPnpmCommand(),
        baseArgs: ["dlx", `--package=${tarballPath}`, "jira-codemode-mcp"],
      };

  return [
    {
      label: "npx",
      command: getNpxCommand(),
      baseArgs: ["--yes", `--package=${tarballPath}`, "jira-codemode-mcp"],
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

function verifyTarballContents(tarballPath: string): void {
  const listRaw = execFileSync("tar", ["-ztf", tarballPath], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const entries = listRaw
    .split(/\r?\n/)
    .map((entry) => entry.trim().replace(/^\.\//, ""))
    .filter((entry) => entry.length > 0);

  for (const entry of entries) {
    if (/(^|\/)\.env($|\.)/.test(entry) || /(^|\/)\.dev\.vars$/.test(entry)) {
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

  console.error(`Tarball verified (${entries.length} entries, zero secret env files).`);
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
  const pkgJson = JSON.parse(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8")) as {
    version: string;
  };
  const tmpRoot = mkdtempSync(join(tmpdir(), "jira-mcp-smoke-pack-"));
  const packDir = join(tmpRoot, "pack");
  const cleanCwd = join(tmpRoot, "clean-cwd");
  const npmCacheDir = join(tmpRoot, "npm-cache");

  mkdirSync(packDir, { recursive: true });
  mkdirSync(cleanCwd, { recursive: true });
  mkdirSync(npmCacheDir, { recursive: true });

  try {
    const tarballPath = buildAndPackTarball(packDir);
    verifyTarballContents(tarballPath);

    const zeroEnv = createZeroJiraEnv(npmCacheDir);
    const runners = resolveRunners(tarballPath);

    for (const runner of runners) {
      assertVersionCommand(runner, cleanCwd, pkgJson.version, zeroEnv);
      await assertMcpStdioRoundTrip(runner, cleanCwd, zeroEnv);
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
