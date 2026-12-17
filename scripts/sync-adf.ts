import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

export const ADF_REGISTRY_URL = "https://registry.npmjs.org/@atlaskit/adf-schema/latest";
export const ADF_SHORTCUT_URL = "http://go.atlassian.com/adf-json-schema";
export const ADF_SCHEMA_ENTRY_SUFFIX = "json-schema/v1/full.json";

const TAR_BLOCK_SIZE = 512;
const SUPPORTED_SRI_ALGORITHMS = new Set(["sha256", "sha384", "sha512"]);

export interface AdfSchemaManifest {
  adfFormatVersion: 1;
  schemaStage: "full";
  packageName: "@atlaskit/adf-schema";
  packageVersion: string;
  sourceUrl: string;
  officialSchemaShortcut: string;
  tarballUrl: string;
  tarballIntegrity: string;
  bytes: number;
  sha256: string;
  updatedAt: string;
}

export interface SyncAdfOptions {
  rootDir?: string;
  force?: boolean;
  schemaOnly?: boolean;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
}

export interface SyncAdfResult {
  manifest: AdfSchemaManifest;
  wroteFiles: boolean;
}

interface NpmRegistryMetadata {
  version: string;
  dist: {
    tarball: string;
    integrity: string;
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readAsciiField(buffer: Buffer, start: number, end: number): string {
  const slice = buffer.subarray(start, end);
  const nulIndex = slice.indexOf(0);
  const effective = nulIndex === -1 ? slice : slice.subarray(0, nulIndex);
  return effective.toString("utf8").trim();
}

function isZeroBlock(block: Buffer): boolean {
  for (const byte of block) {
    if (byte !== 0) {
      return false;
    }
  }
  return true;
}

function verifyTarHeaderChecksum(header: Buffer): void {
  const expectedOctal = readAsciiField(header, 148, 156);
  const expected = Number.parseInt(expectedOctal, 8);
  if (Number.isNaN(expected)) {
    throw new Error(`Invalid tar header checksum: "${expectedOctal}"`);
  }

  let actual = 0;
  for (let i = 0; i < TAR_BLOCK_SIZE; i += 1) {
    actual += i >= 148 && i < 156 ? 0x20 : (header[i] ?? 0);
  }
  if (actual !== expected) {
    throw new Error(`Tar header checksum mismatch (expected ${expected}, got ${actual})`);
  }
}

function parseTarSize(header: Buffer): number {
  const firstByte = header[124] ?? 0;
  if ((firstByte & 0x80) !== 0) {
    let size = firstByte & 0x7f;
    for (let i = 125; i < 136; i += 1) {
      size = size * 256 + (header[i] ?? 0);
    }
    return size;
  }
  const octalText = readAsciiField(header, 124, 136);
  if (octalText.length === 0) {
    return 0;
  }
  const parsed = Number.parseInt(octalText, 8);
  if (Number.isNaN(parsed) || parsed < 0) {
    throw new Error(`Invalid tar entry size: "${octalText}"`);
  }
  return parsed;
}

function parsePaxPath(data: Buffer): string | undefined {
  const text = data.toString("utf8");
  for (const line of text.split("\n")) {
    const spaceIdx = line.indexOf(" ");
    if (spaceIdx === -1) {
      continue;
    }
    const kv = line.slice(spaceIdx + 1);
    if (kv.startsWith("path=")) {
      return kv.slice("path=".length);
    }
  }
  return undefined;
}

function resolveTarEntryName(header: Buffer, paxPath?: string, gnuLongName?: string): string {
  if (gnuLongName !== undefined) {
    return gnuLongName;
  }
  if (paxPath !== undefined) {
    return paxPath;
  }
  const name = readAsciiField(header, 0, 100);
  const prefix = readAsciiField(header, 345, 500);
  return prefix.length > 0 ? `${prefix}/${name}` : name;
}

/**
 * Extract the first regular file from an uncompressed POSIX ustar tar buffer matching `predicate`.
 */
export function extractTarEntry(
  tarBuffer: Buffer,
  predicate: (entryName: string) => boolean,
): Buffer | undefined {
  let offset = 0;
  let paxPath: string | undefined;
  let gnuLongName: string | undefined;

  while (offset + TAR_BLOCK_SIZE <= tarBuffer.byteLength) {
    const header = tarBuffer.subarray(offset, offset + TAR_BLOCK_SIZE);
    offset += TAR_BLOCK_SIZE;

    if (isZeroBlock(header)) {
      break;
    }
    verifyTarHeaderChecksum(header);

    const size = parseTarSize(header);
    const typeFlag = String.fromCharCode(header[156] ?? 0);
    const paddedSize = Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    if (offset + size > tarBuffer.byteLength) {
      throw new Error("Truncated tar entry payload");
    }

    const payload = tarBuffer.subarray(offset, offset + size);
    offset += Math.min(paddedSize, tarBuffer.byteLength - offset);

    if (typeFlag === "x") {
      paxPath = parsePaxPath(payload);
      continue;
    }
    if (typeFlag === "L") {
      gnuLongName = payload.toString("utf8").replace(/\0+$/, "");
      continue;
    }

    const entryName = resolveTarEntryName(header, paxPath, gnuLongName);
    paxPath = undefined;
    gnuLongName = undefined;

    const isRegularFile = typeFlag === "0" || typeFlag === "\0";
    if (isRegularFile && predicate(entryName)) {
      return Buffer.from(payload);
    }
  }

  return undefined;
}

/**
 * Verify tarball bytes against an npm SRI integrity digest (for example `sha512-...`).
 */
export function verifyTarballIntegrity(tarballBytes: Buffer, integrity: string): void {
  const dashIndex = integrity.indexOf("-");
  if (dashIndex === -1) {
    throw new Error(`Invalid SRI integrity string: "${integrity}"`);
  }
  const algorithm = integrity.slice(0, dashIndex);
  const expectedBase64 = integrity.slice(dashIndex + 1).trim();
  if (!SUPPORTED_SRI_ALGORITHMS.has(algorithm)) {
    throw new Error(`Unsupported tarball integrity algorithm: "${algorithm}"`);
  }

  const actualDigest = createHash(algorithm).update(tarballBytes).digest();
  const expectedDigest = Buffer.from(expectedBase64, "base64");
  if (
    actualDigest.byteLength !== expectedDigest.byteLength ||
    !timingSafeEqual(actualDigest, expectedDigest)
  ) {
    throw new Error(`Tarball ${algorithm} integrity verification failed`);
  }
}

function validateRegistryMetadata(raw: unknown): NpmRegistryMetadata {
  if (!isPlainRecord(raw) || typeof raw.version !== "string" || !isPlainRecord(raw.dist)) {
    throw new Error("Unexpected npm registry response for @atlaskit/adf-schema");
  }
  const { tarball, integrity } = raw.dist;
  if (typeof tarball !== "string" || typeof integrity !== "string") {
    throw new Error("Missing dist.tarball or dist.integrity in @atlaskit/adf-schema metadata");
  }
  return {
    version: raw.version,
    dist: { tarball, integrity },
  };
}

async function fetchNpmPackageMetadata(
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<NpmRegistryMetadata> {
  const response = await fetchImpl(ADF_REGISTRY_URL, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch ${ADF_REGISTRY_URL}: HTTP ${response.status} ${response.statusText}`,
    );
  }
  return validateRegistryMetadata(await response.json());
}

async function fetchTarballBytes(
  tarballUrl: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<Buffer> {
  const response = await fetchImpl(tarballUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch tarball ${tarballUrl}: HTTP ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function readExistingManifest(manifestPath: string): AdfSchemaManifest | undefined {
  if (!existsSync(manifestPath)) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (!isPlainRecord(parsed) || typeof parsed.sha256 !== "string") {
      return undefined;
    }
    return parsed as unknown as AdfSchemaManifest;
  } catch {
    return undefined;
  }
}

function updateLineWithSemver(line: string, version: string): string {
  return line.replace(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/, version);
}

function updateLineWithHexDigest(line: string, sha256: string): string {
  return line.replace(/`[a-f0-9]{4,64}`|[a-f0-9]{32,64}/i, (match) =>
    match.startsWith("`") ? `\`${sha256}\`` : sha256,
  );
}

function updateSkillFrontmatter(text: string, version: string, sha256: string): string {
  return text
    .replace(/(atlaskit_adf_schema_version:\s*["']?)([^"'\n]+)(["']?)/, `$1${version}$3`)
    .replace(/(schema_sha256:\s*["']?)([^"'\n]+)(["']?)/, `$1${sha256}$3`);
}

function updateGenerationMarkdown(
  text: string,
  version: string,
  sha256: string,
  updatedAt: string,
): string {
  const dateOnly = updatedAt.slice(0, 10);
  return text
    .split("\n")
    .map((line) => {
      if (/@atlaskit\/adf-schema|package\s*version|schema\s*version/i.test(line)) {
        return updateLineWithSemver(line, version);
      }
      if (/sha-?256/i.test(line)) {
        return updateLineWithHexDigest(line, sha256);
      }
      if (/^-\s+\*\*(?:Generated|Updated):\*\*/i.test(line)) {
        return line.replace(/\d{4}-\d{2}-\d{2}/, dateOnly);
      }
      return line;
    })
    .join("\n");
}

/**
 * Update recorded `@atlaskit/adf-schema` version and `sha256` metadata in skill docs when present.
 */
export function updateSkillMetadataFiles(
  skillDir: string,
  packageVersion: string,
  sha256: string,
  updatedAt: string,
): void {
  const skillPath = resolve(skillDir, "SKILL.md");
  if (existsSync(skillPath)) {
    const current = readFileSync(skillPath, "utf8");
    const updated = updateSkillFrontmatter(current, packageVersion, sha256);
    if (updated !== current) {
      writeFileSync(skillPath, updated, "utf8");
    }
  }

  const generationPath = resolve(skillDir, "GENERATION.md");
  if (existsSync(generationPath)) {
    const current = readFileSync(generationPath, "utf8");
    const updated = updateGenerationMarkdown(current, packageVersion, sha256, updatedAt);
    if (updated !== current) {
      writeFileSync(generationPath, updated, "utf8");
    }
  }
}

/**
 * Download `@atlaskit/adf-schema`, verify its tarball integrity, and write minified ADF v1 schema.
 */
export async function syncAdfSchema(options: SyncAdfOptions = {}): Promise<SyncAdfResult> {
  const rootDir = options.rootDir ?? resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const force = options.force ?? false;
  const schemaOnly = options.schemaOnly ?? false;
  const fetchImpl = options.fetchImpl ?? fetch;

  const metadata = await fetchNpmPackageMetadata(fetchImpl);
  const tarballBytes = await fetchTarballBytes(metadata.dist.tarball, fetchImpl);
  verifyTarballIntegrity(tarballBytes, metadata.dist.integrity);

  const tarBuffer = gunzipSync(tarballBytes);
  const rawSchemaBytes = extractTarEntry(tarBuffer, (name) =>
    name.endsWith(ADF_SCHEMA_ENTRY_SUFFIX),
  );
  if (!rawSchemaBytes) {
    throw new Error(`Could not find ${ADF_SCHEMA_ENTRY_SUFFIX} inside tarball`);
  }

  const parsedSchema: unknown = JSON.parse(rawSchemaBytes.toString("utf8"));
  const minifiedBuffer = Buffer.from(JSON.stringify(parsedSchema), "utf8");
  const sha256 = createHash("sha256").update(minifiedBuffer).digest("hex");

  const schemaDir = resolve(rootDir, "scripts/adf/schema");
  const schemaPath = resolve(schemaDir, "adf-v1-full.min.json");
  const manifestPath = resolve(schemaDir, "manifest.json");
  const existingManifest = readExistingManifest(manifestPath);

  if (!force && existingManifest?.sha256 === sha256 && existsSync(schemaPath)) {
    console.error(
      `ADF v1 schema already up to date (sha256=${sha256}, version=${existingManifest.packageVersion}).`,
    );
    return { manifest: existingManifest, wroteFiles: false };
  }

  const updatedAt = new Date().toISOString();
  const manifest: AdfSchemaManifest = {
    adfFormatVersion: 1,
    schemaStage: "full",
    packageName: "@atlaskit/adf-schema",
    packageVersion: metadata.version,
    sourceUrl: ADF_REGISTRY_URL,
    officialSchemaShortcut: ADF_SHORTCUT_URL,
    tarballUrl: metadata.dist.tarball,
    tarballIntegrity: metadata.dist.integrity,
    bytes: minifiedBuffer.byteLength,
    sha256,
    updatedAt,
  };

  mkdirSync(schemaDir, { recursive: true });
  writeFileSync(schemaPath, minifiedBuffer);
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  if (!schemaOnly) {
    const skillDir = resolve(rootDir, "skills/jira-codemode-adf");
    updateSkillMetadataFiles(skillDir, manifest.packageVersion, manifest.sha256, updatedAt);
  }

  console.error(
    `Synced @atlaskit/adf-schema@${manifest.packageVersion} (${manifest.bytes} bytes, sha256=${manifest.sha256}).`,
  );
  return { manifest, wroteFiles: true };
}

function parseCliFlags(argv: readonly string[]): { force: boolean; schemaOnly: boolean } {
  return {
    force: argv.includes("--force"),
    schemaOnly: argv.includes("--schema-only"),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const flags = parseCliFlags(process.argv.slice(2));
  syncAdfSchema(flags).catch((error: unknown) => {
    console.error("Failed to sync ADF schema:", error);
    process.exitCode = 1;
  });
}
