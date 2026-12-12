import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, createWriteStream, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const PINNED_VERSION = process.env.MCP_PUBLISHER_VERSION ?? "v1.8.26";
const REPO_ROOT = resolve(import.meta.dirname, "..");
const BIN_DIR = resolve(REPO_ROOT, ".cache", "bin");

const CHECKSUMS_V1_8_26: Readonly<Record<string, string>> = {
  "mcp-publisher_linux_amd64.tar.gz":
    "0236fbded8db89b856ac1497158895350e29343e57d6106647ee30cd570af2e6",
  "mcp-publisher_linux_arm64.tar.gz":
    "7cbffa380b17607e9f1e29c5f4622b61cb012b201d51ae03714f20995165a730",
  "mcp-publisher_darwin_amd64.tar.gz":
    "81342d22f6d543c2a09c9d5c3f14483b5d063b90091582c2a46b82c86ba02977",
  "mcp-publisher_darwin_arm64.tar.gz":
    "4fb911a3cfc13601ef8b4472f8da5908f5755b9605ac2efd79724d56e212438e",
  "mcp-publisher_windows_amd64.tar.gz":
    "78ce28c93b3f44df8fbb3046be65aa608ca76b919c0b13490b582e8449dd2ab7",
  "mcp-publisher_windows_arm64.tar.gz":
    "921d1f3f677fafab66a68f906457f86274e99938da4832ceaf91701d975379e6",
};

interface TargetPlatform {
  os: "linux" | "darwin" | "windows";
  arch: "amd64" | "arm64";
  binaryName: string;
}

function resolveTargetPlatform(): TargetPlatform {
  const platformMap: Partial<Record<NodeJS.Platform, TargetPlatform["os"]>> = {
    linux: "linux",
    darwin: "darwin",
    win32: "windows",
  };
  const archMap: Partial<Record<string, TargetPlatform["arch"]>> = {
    x64: "amd64",
    arm64: "arm64",
  };

  const os = platformMap[process.platform];
  const arch = archMap[process.arch];
  if (!os || !arch) {
    throw new Error(`Unsupported platform for mcp-publisher: ${process.platform}/${process.arch}`);
  }

  return {
    os,
    arch,
    binaryName: os === "windows" ? "mcp-publisher.exe" : "mcp-publisher",
  };
}

function resolveDownloadUrl(archiveName: string): string {
  if (PINNED_VERSION === "latest") {
    return `https://github.com/modelcontextprotocol/registry/releases/latest/download/${archiveName}`;
  }
  const tag = PINNED_VERSION.startsWith("v") ? PINNED_VERSION : `v${PINNED_VERSION}`;
  return `https://github.com/modelcontextprotocol/registry/releases/download/${tag}/${archiveName}`;
}

async function computeFileSha256(filePath: string): Promise<string> {
  const { readFile } = await import("node:fs/promises");
  const contents = await readFile(filePath);
  return createHash("sha256").update(contents).digest("hex");
}

async function ensureMcpPublisherBinary(): Promise<string> {
  const target = resolveTargetPlatform();
  const binaryPath = resolve(BIN_DIR, target.binaryName);
  if (existsSync(binaryPath)) {
    return binaryPath;
  }

  mkdirSync(BIN_DIR, { recursive: true });
  const archiveName = `mcp-publisher_${target.os}_${target.arch}.tar.gz`;
  const archivePath = resolve(BIN_DIR, archiveName);
  const url = resolveDownloadUrl(archiveName);

  console.error(`Downloading ${archiveName} (${PINNED_VERSION}) from ${url}...`);
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`Failed to download mcp-publisher (${response.status} ${response.statusText})`);
  }

  await pipeline(
    Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
    createWriteStream(archivePath),
  );

  try {
    const expectedSha = PINNED_VERSION === "v1.8.26" ? CHECKSUMS_V1_8_26[archiveName] : undefined;
    if (expectedSha) {
      const actualSha = await computeFileSha256(archivePath);
      if (actualSha !== expectedSha) {
        throw new Error(
          `SHA-256 mismatch for ${archiveName}: expected ${expectedSha}, got ${actualSha}`,
        );
      }
    }

    const extract = spawnSync("tar", ["-xzf", archivePath, "-C", dirname(binaryPath)], {
      stdio: "inherit",
    });
    if (extract.status !== 0) {
      throw new Error(`Failed to extract ${archiveName} (exit ${extract.status ?? "unknown"})`);
    }
  } finally {
    rmSync(archivePath, { force: true });
  }

  if (!existsSync(binaryPath)) {
    throw new Error(`Expected extracted binary at ${binaryPath}, but it was not found.`);
  }

  if (target.os !== "windows") {
    chmodSync(binaryPath, 0o755);
  }

  return binaryPath;
}

function buildCommandArgs(argv: readonly string[]): string[] {
  const [subcommand, ...rest] = argv;
  if (!subcommand) {
    return ["validate"];
  }
  if (subcommand === "validate" || subcommand === "publish" || subcommand === "login") {
    return [subcommand, ...rest];
  }
  throw new Error(
    `Unsupported command "${subcommand}". Usage: tsx scripts/mcp-registry.ts [validate|publish|login] [args...]`,
  );
}

async function main(): Promise<void> {
  const args = buildCommandArgs(process.argv.slice(2));
  const binaryPath = await ensureMcpPublisherBinary();
  const result = spawnSync(binaryPath, args, {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  process.exit(result.status ?? 1);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`mcp-registry error: ${message}`);
  process.exit(1);
});
