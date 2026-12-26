import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, createWriteStream, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const DEFAULT_VERSION = "v1.8.43";

function normalizeVersion(rawVersion: string): string {
  if (rawVersion === "latest" || rawVersion.startsWith("v")) {
    return rawVersion;
  }
  return `v${rawVersion}`;
}

const PINNED_VERSION = normalizeVersion(process.env.MCP_PUBLISHER_VERSION ?? DEFAULT_VERSION);
const REPO_ROOT = resolve(import.meta.dirname, "..");
const BIN_DIR = resolve(REPO_ROOT, ".cache", "bin", PINNED_VERSION);

const CHECKSUMS_BY_VERSION: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "v1.8.43": {
    "mcp-publisher_linux_amd64.tar.gz":
      "e648d3fb336d7d80e3a4b3e4cdf34fd3af0aeec7c97f5e3d31ef38ef5f59b4e1",
    "mcp-publisher_linux_arm64.tar.gz":
      "a3c7707b5ec9fdd72568c4c87784d2cbef3adc760b3d120833bbd03d029e68d7",
    "mcp-publisher_darwin_amd64.tar.gz":
      "b8fe9caaf88c57f8713d5b5a9dbde901af4f0f7c58db9619a01de628d0258449",
    "mcp-publisher_darwin_arm64.tar.gz":
      "edde7cdc10a44e21de106d6bc5e7bcf7b4b41c571a09a127cfceeadad72685f7",
    "mcp-publisher_windows_amd64.tar.gz":
      "ed928c160000d57567f31d920b29845f728bc7ce6048308cd0d55fb9b3b429e8",
    "mcp-publisher_windows_arm64.tar.gz":
      "dfcfeeec4496d6bbf6630be0c4f86594de48394a265fc38356b0297dc288f453",
  },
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

function resolveExpectedChecksum(version: string, archiveName: string): string {
  const expectedSha = CHECKSUMS_BY_VERSION[version]?.[archiveName];
  if (!expectedSha) {
    throw new Error(
      `No pinned SHA-256 checksum for mcp-publisher ${version} (${archiveName}). Refusing to use an unverified binary.`,
    );
  }
  return expectedSha;
}

async function ensureMcpPublisherBinary(): Promise<string> {
  const target = resolveTargetPlatform();
  const archiveName = `mcp-publisher_${target.os}_${target.arch}.tar.gz`;
  const expectedSha = resolveExpectedChecksum(PINNED_VERSION, archiveName);

  const binaryPath = resolve(BIN_DIR, target.binaryName);
  if (existsSync(binaryPath)) {
    return binaryPath;
  }

  mkdirSync(BIN_DIR, { recursive: true });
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
    const actualSha = await computeFileSha256(archivePath);
    if (actualSha !== expectedSha) {
      throw new Error(
        `SHA-256 mismatch for ${archiveName}: expected ${expectedSha}, got ${actualSha}`,
      );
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
