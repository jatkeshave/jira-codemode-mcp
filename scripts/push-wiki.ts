import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const DEFAULT_WIKI_URL = "https://github.com/jatkeshave/jira-codemode-mcp.wiki.git";
const REPO_ROOT = resolve(import.meta.dirname, "..");
const WIKI_SOURCE_DIR = resolve(REPO_ROOT, "wiki");

function runGit(args: string[], cwd: string): { ok: boolean; stdout: string; stderr: string } {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function buildAuthenticatedWikiUrl(): string {
  const rawUrl = process.env.WIKI_REPO_URL ?? DEFAULT_WIKI_URL;
  const token = process.env.GITHUB_TOKEN;
  if (!token || !rawUrl.startsWith("https://")) {
    return rawUrl;
  }
  const parsed = new URL(rawUrl);
  if (!parsed.username) {
    parsed.username = "x-access-token";
    parsed.password = token;
  }
  return parsed.toString();
}

function listMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((entry) => entry.endsWith(".md"))
    .sort();
}

function mirrorWikiDirectory(sourceDir: string, targetDir: string): string[] {
  const sourceFiles = listMarkdownFiles(sourceDir);
  if (sourceFiles.length === 0) {
    throw new Error(`No Markdown files found in ${sourceDir}`);
  }

  const targetFiles = new Set(listMarkdownFiles(targetDir));
  for (const existing of targetFiles) {
    if (!sourceFiles.includes(existing)) {
      rmSync(join(targetDir, existing), { force: true });
    }
  }

  mkdirSync(targetDir, { recursive: true });
  for (const file of sourceFiles) {
    copyFileSync(join(sourceDir, file), join(targetDir, file));
  }

  return sourceFiles;
}

function ensureGitIdentity(repoDir: string): void {
  const nameCheck = runGit(["config", "user.name"], repoDir);
  if (!nameCheck.ok || !nameCheck.stdout.trim()) {
    runGit(["config", "user.name", "github-actions[bot]"], repoDir);
  }
  const emailCheck = runGit(["config", "user.email"], repoDir);
  if (!emailCheck.ok || !emailCheck.stdout.trim()) {
    runGit(
      ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"],
      repoDir,
    );
  }
}

function printWikiInitializationGuide(stderr: string): void {
  console.error("Failed to clone the GitHub Wiki repository.");
  if (stderr.trim()) {
    console.error(`Git output: ${stderr.trim()}`);
  }
  console.error("");
  console.error("If the Wiki has not been initialized on GitHub yet:");
  console.error("  1. Open https://github.com/jatkeshave/jira-codemode-mcp/wiki");
  console.error("  2. Click 'Create the first page' and save the initial placeholder page.");
  console.error("  3. Re-run: pnpm run wiki:push");
}

function main(): void {
  const dryRun = process.argv.includes("--dry-run");
  const wikiUrl = buildAuthenticatedWikiUrl();
  const tempRoot = mkdtempSync(join(tmpdir(), "jira-codemode-wiki-"));
  const cloneDir = join(tempRoot, "wiki");

  try {
    const clone = runGit(["clone", "--depth", "1", wikiUrl, cloneDir], tempRoot);
    if (!clone.ok) {
      printWikiInitializationGuide(clone.stderr);
      process.exitCode = 1;
      return;
    }

    const syncedFiles = mirrorWikiDirectory(WIKI_SOURCE_DIR, cloneDir);
    const status = runGit(["status", "--porcelain"], cloneDir);
    if (!status.ok) {
      throw new Error(`git status failed: ${status.stderr}`);
    }

    if (!status.stdout.trim()) {
      console.log("Wiki is already up to date.");
      return;
    }

    if (dryRun) {
      console.log(`Dry run: ${syncedFiles.length} wiki file(s) staged for sync:`);
      console.log(status.stdout.trim());
      return;
    }

    ensureGitIdentity(cloneDir);
    const add = runGit(["add", "-A"], cloneDir);
    if (!add.ok) {
      throw new Error(`git add failed: ${add.stderr}`);
    }

    const commit = runGit(
      ["commit", "-m", "docs(wiki): sync wiki pages from repository"],
      cloneDir,
    );
    if (!commit.ok) {
      throw new Error(`git commit failed: ${commit.stderr}`);
    }

    const push = runGit(["push", "origin", "HEAD"], cloneDir);
    if (!push.ok) {
      throw new Error(`git push failed: ${push.stderr}`);
    }

    console.log(`Synced ${syncedFiles.length} wiki page(s) to GitHub Wiki.`);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

main();
