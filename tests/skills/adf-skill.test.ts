import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validateAdfDocument } from "../../scripts/adf/validate.js";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const SKILL_DIR = resolve(REPO_ROOT, "skills/jira-codemode-adf");
const CLI_PATH = resolve(SKILL_DIR, "scripts/adf-cli.mjs");

function collectMarkdownFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMarkdownFiles(fullPath));
    } else if (entry.name.endsWith(".md")) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function extractJsonCodeBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const regex = /```json\r?\n([\s\S]*?)```/g;
  for (const match of markdown.matchAll(regex)) {
    const body = match[1]?.trim();
    if (body) {
      blocks.push(body);
    }
  }
  return blocks;
}

function collectNestedAdfDocs(value: unknown, found: unknown[] = []): unknown[] {
  if (!value || typeof value !== "object") {
    return found;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectNestedAdfDocs(item, found);
    }
    return found;
  }
  const record = value as Record<string, unknown>;
  if (record.type === "doc") {
    found.push(record);
    return found;
  }
  for (const child of Object.values(record)) {
    collectNestedAdfDocs(child, found);
  }
  return found;
}

function runCliFromTempDir(
  args: readonly string[],
  input?: string,
): { status: number; stdout: string; stderr: string } {
  const cwd = mkdtempSync(join(tmpdir(), "adf-skill-cli-"));
  try {
    const stdout = execFileSync("node", [CLI_PATH, ...args], {
      cwd,
      input,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err: unknown) {
    const execErr = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: execErr.status ?? 1,
      stdout: execErr.stdout ?? "",
      stderr: execErr.stderr ?? "",
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe("jira-codemode-adf skill packaging and metadata", () => {
  it("registers skills/ in .agents/skills.json and satisfies skill metadata constraints", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(REPO_ROOT, ".agents/skills.json"), "utf8"),
    ) as {
      entries: Array<{ path: string }>;
    };
    expect(manifest.entries.some((entry) => entry.path === "skills")).toBe(true);

    const schemaManifest = JSON.parse(
      readFileSync(resolve(REPO_ROOT, "scripts/adf/schema/manifest.json"), "utf8"),
    ) as { packageVersion: string; sha256: string };

    const skillText = readFileSync(resolve(SKILL_DIR, "SKILL.md"), "utf8");
    const generationText = readFileSync(resolve(SKILL_DIR, "GENERATION.md"), "utf8");

    const wordCount = skillText.trim().split(/\s+/).length;
    expect(wordCount).toBeLessThan(300);

    const descMatch = skillText.match(/^description:\s*"([^"]+)"/m);
    expect(descMatch?.[1]).toBeDefined();
    expect(descMatch?.[1]?.startsWith("Use when")).toBe(true);
    expect((descMatch?.[1] ?? "").length).toBeLessThan(500);

    expect(skillText).toContain("name: jira-codemode-adf");
    expect(skillText).toContain(`atlaskit_adf_schema_version: "${schemaManifest.packageVersion}"`);
    expect(skillText).toContain(`schema_sha256: "${schemaManifest.sha256}"`);

    expect(generationText).toContain(schemaManifest.packageVersion);
    expect(generationText).toContain(schemaManifest.sha256);

    const relativeLinks = [...skillText.matchAll(/\]\((\.[^)]+)\)/g)].map((m) => m[1] ?? "");
    expect(relativeLinks.length).toBeGreaterThanOrEqual(4);
    for (const rel of relativeLinks) {
      expect(existsSync(resolve(SKILL_DIR, rel))).toBe(true);
    }

    for (const refName of ["block-nodes.md", "inline-and-marks.md", "jira-codemode-patterns.md"]) {
      const refText = readFileSync(resolve(SKILL_DIR, "references", refName), "utf8");
      const lines = refText.split(/\r?\n/);
      if (lines.length >= 100) {
        expect(refText).toContain("## Contents");
      }
      for (const rel of [...refText.matchAll(/\]\((\.[^)]+)\)/g)].map((m) => m[1] ?? "")) {
        expect(existsSync(resolve(SKILL_DIR, "references", rel))).toBe(true);
      }
    }
  });

  it("validates every standalone and embedded ADF JSON snippet across skills/jira-codemode-adf/**/*.md", () => {
    const markdownFiles = collectMarkdownFiles(SKILL_DIR);
    expect(markdownFiles.length).toBe(5);

    let validatedDocs = 0;
    for (const mdFile of markdownFiles) {
      const content = readFileSync(mdFile, "utf8");
      for (const rawJson of extractJsonCodeBlocks(content)) {
        if (rawJson.includes("[...]")) {
          continue;
        }
        const parsed: unknown = JSON.parse(rawJson);
        for (const doc of collectNestedAdfDocs(parsed)) {
          const result = validateAdfDocument(doc);
          expect(result.errors, `Expected valid ADF in ${mdFile}`).toEqual([]);
          expect(result.valid, `Expected valid ADF in ${mdFile}`).toBe(true);
          validatedDocs += 1;
        }
      }
    }

    expect(validatedDocs).toBeGreaterThanOrEqual(4);
  });
});

describe("jira-codemode-adf negative trap diagnostics", () => {
  it("fails with actionable diagnostics across documented ADF v1 traps", () => {
    const trapFixtures: ReadonlyArray<{ name: string; expectedCode: string; doc: unknown }> = [
      {
        name: "empty text node",
        expectedCode: "adf:empty-text",
        doc: {
          version: 1,
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
        },
      },
      {
        name: "bold inline code mark conflict",
        expectedCode: "adf:code-mark-conflict",
        doc: {
          version: 1,
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "POST /v1/charge",
                  marks: [{ type: "code" }, { type: "strong" }],
                },
              ],
            },
          ],
        },
      },
      {
        name: "marks inside codeBlock",
        expectedCode: "adf:codeblock-marks",
        doc: {
          version: 1,
          type: "doc",
          content: [
            {
              type: "codeBlock",
              attrs: { language: "typescript" },
              content: [
                {
                  type: "text",
                  text: "retryCount = 3;",
                  marks: [{ type: "link", attrs: { href: "https://runbook.internal/retry" } }],
                },
              ],
            },
          ],
        },
      },
      {
        name: "raw text inside listItem, tableCell, and tableHeader",
        expectedCode: "adf:raw-text-in-container",
        doc: {
          version: 1,
          type: "doc",
          content: [
            {
              type: "bulletList",
              content: [{ type: "listItem", content: [{ type: "text", text: "Unwrapped" }] }],
            },
            {
              type: "table",
              content: [
                {
                  type: "tableRow",
                  content: [
                    { type: "tableHeader", content: [{ type: "text", text: "Raw header" }] },
                    { type: "tableCell", content: [{ type: "text", text: "Raw cell" }] },
                  ],
                },
              ],
            },
          ],
        },
      },
      {
        name: "expand inside tableCell",
        expectedCode: "adf:expand-in-table-cell",
        doc: {
          version: 1,
          type: "doc",
          content: [
            {
              type: "table",
              content: [
                {
                  type: "tableRow",
                  content: [
                    {
                      type: "tableCell",
                      content: [
                        {
                          type: "expand",
                          attrs: { title: "Raw Stacktrace" },
                          content: [
                            { type: "paragraph", content: [{ type: "text", text: "Timeout" }] },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      {
        name: "numeric date timestamp",
        expectedCode: "adf:date-timestamp-format",
        doc: {
          version: 1,
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "date", attrs: { timestamp: 1797724800000 } }],
            },
          ],
        },
      },
      {
        name: "unsupported orange status color",
        expectedCode: "adf:status-invalid-color",
        doc: {
          version: 1,
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "status", attrs: { text: "DEGRADED", color: "orange" } }],
            },
          ],
        },
      },
    ];

    for (const fixture of trapFixtures) {
      const result = validateAdfDocument(fixture.doc);
      expect(result.valid, `${fixture.name} should fail validation`).toBe(false);
      const match = result.errors.find((err) => err.code === fixture.expectedCode);
      expect(match, `${fixture.name} should report ${fixture.expectedCode}`).toBeDefined();
      expect(match?.hint?.length ?? 0).toBeGreaterThan(0);
    }
  });
});

describe("adf-cli.mjs invocation from os.tmpdir() with zero node_modules", () => {
  it("runs validate and export --format text|markdown|html cleanly from an empty temp cwd", () => {
    const sampleDoc = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Incident Report" }],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Status: " },
            { type: "status", attrs: { text: "DEGRADED", color: "yellow" } },
            { type: "text", text: " Due: " },
            { type: "date", attrs: { timestamp: "1797724800000" } },
          ],
        },
      ],
    };
    const jsonPayload = JSON.stringify(sampleDoc);

    const tempInputDir = mkdtempSync(join(tmpdir(), "adf-skill-fixture-"));
    try {
      const payloadFile = join(tempInputDir, "incident.json");
      writeFileSync(payloadFile, jsonPayload, "utf8");

      const validateResult = runCliFromTempDir(["validate", payloadFile, "--json"]);
      expect(validateResult.status).toBe(0);
      expect(JSON.parse(validateResult.stdout)).toMatchObject({
        valid: true,
        errors: [],
        warnings: [],
      });

      const textResult = runCliFromTempDir(["export", payloadFile, "--format", "text"]);
      expect(textResult.status).toBe(0);
      expect(textResult.stdout).toContain("Incident Report");
      expect(textResult.stdout).toContain("[DEGRADED]");
      expect(textResult.stdout).toContain("2026-12-20");

      const markdownResult = runCliFromTempDir(["export", "--format", "markdown"], jsonPayload);
      expect(markdownResult.status).toBe(0);
      expect(markdownResult.stdout).toContain("## Incident Report");
      expect(markdownResult.stdout).toContain("`[DEGRADED]`");
      expect(markdownResult.stdout).toContain("2026-12-20");

      const htmlResult = runCliFromTempDir(["export", payloadFile, "--format", "html"]);
      expect(htmlResult.status).toBe(0);
      expect(htmlResult.stdout).toContain("<h2>Incident Report</h2>");
      expect(htmlResult.stdout).toContain("DEGRADED");
    } finally {
      rmSync(tempInputDir, { recursive: true, force: true });
    }
  });
});
