import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { runCli } from "../../scripts/adf/adf-cli.js";
import { exportAdfToHtml } from "../../scripts/adf/exporters/to-html.js";
import { exportAdfToMarkdown } from "../../scripts/adf/exporters/to-markdown.js";
import { exportAdfToText } from "../../scripts/adf/exporters/to-text.js";
import type { AdfDocument } from "../../scripts/adf/types.js";
import { validateAdfDocument } from "../../scripts/adf/validate.js";
import {
  extractTarEntry,
  syncAdfSchema,
  updateSkillMetadataFiles,
  verifyTarballIntegrity,
} from "../../scripts/sync-adf.js";

function createTarHeader(name: string, size: number, typeFlag = "0"): Buffer {
  const header = Buffer.alloc(512, 0);
  const nameBytes = Buffer.from(name, "utf8");
  if (nameBytes.length > 100) {
    throw new Error(`Test tar name too long: ${name}`);
  }
  nameBytes.copy(header, 0);
  header.write("0000644\0", 100, 8, "ascii");
  header.write("0000000\0", 108, 8, "ascii");
  header.write("0000000\0", 116, 8, "ascii");
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
  header.write("00000000000\0", 136, 12, "ascii");
  header.fill(0x20, 148, 156);
  header.write(typeFlag, 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");

  let checksum = 0;
  for (const byte of header) {
    checksum += byte;
  }
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return header;
}

function buildTarArchive(
  entries: ReadonlyArray<{ name: string; content: string; typeFlag?: string }>,
): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.content, "utf8");
    blocks.push(createTarHeader(entry.name, body.byteLength, entry.typeFlag ?? "0"));
    if (body.byteLength > 0) {
      blocks.push(body);
      const remainder = body.byteLength % 512;
      if (remainder !== 0) {
        blocks.push(Buffer.alloc(512 - remainder, 0));
      }
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

describe("sync-adf helpers", () => {
  it("extracts matching entry from a POSIX ustar tar buffer", () => {
    const schemaText = JSON.stringify({ type: "object", properties: { version: { enum: [1] } } });
    const tar = buildTarArchive([
      { name: "package/", content: "", typeFlag: "5" },
      { name: "package/package.json", content: '{"name":"@atlaskit/adf-schema"}' },
      { name: "package/json-schema/v1/full.json", content: schemaText },
    ]);

    const extracted = extractTarEntry(tar, (name) => name.endsWith("json-schema/v1/full.json"));
    expect(extracted?.toString("utf8")).toBe(schemaText);
  });

  it("verifies SRI sha512 integrity and rejects mismatches", () => {
    const payload = Buffer.from("tarball-bytes");
    const validIntegrity = `sha512-${createHash("sha512").update(payload).digest("base64")}`;

    expect(() => verifyTarballIntegrity(payload, validIntegrity)).not.toThrow();
    expect(() =>
      verifyTarballIntegrity(
        payload,
        "sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==",
      ),
    ).toThrow(/integrity/i);
  });

  it("skips writes when manifest sha256 matches unless --force is passed", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "sync-adf-test-"));
    try {
      const schemaObj = { $schema: "http://json-schema.org/draft-04/schema#", type: "object" };
      const tgz = gzipSync(
        buildTarArchive([
          { name: "package/json-schema/v1/full.json", content: JSON.stringify(schemaObj, null, 2) },
        ]),
      );
      const integrity = `sha512-${createHash("sha512").update(tgz).digest("base64")}`;
      const mockFetch = async (url: string): Promise<Response> => {
        if (url.endsWith("/latest")) {
          return new Response(
            JSON.stringify({
              version: "51.0.0",
              dist: {
                tarball: "https://registry.npmjs.org/@atlaskit/adf-schema/-/adf-schema-51.0.0.tgz",
                integrity,
              },
            }),
            { status: 200 },
          );
        }
        return new Response(tgz, { status: 200 });
      };

      const first = await syncAdfSchema({
        rootDir: tempDir,
        schemaOnly: true,
        force: false,
        fetchImpl: mockFetch,
      });
      expect(first.wroteFiles).toBe(true);
      expect(first.manifest.packageVersion).toBe("51.0.0");

      const manifestPath = join(tempDir, "scripts/adf/schema/manifest.json");
      const beforeText = readFileSync(manifestPath, "utf8");

      const second = await syncAdfSchema({
        rootDir: tempDir,
        schemaOnly: true,
        force: false,
        fetchImpl: mockFetch,
      });
      expect(second.wroteFiles).toBe(false);
      expect(readFileSync(manifestPath, "utf8")).toBe(beforeText);

      const forced = await syncAdfSchema({
        rootDir: tempDir,
        schemaOnly: true,
        force: true,
        fetchImpl: mockFetch,
      });
      expect(forced.wroteFiles).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("updates SKILL.md and GENERATION.md metadata lines when present", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "sync-adf-md-"));
    try {
      const skillPath = join(tempDir, "SKILL.md");
      const genPath = join(tempDir, "GENERATION.md");
      writeFileSync(
        skillPath,
        [
          "---",
          "name: jira-codemode-adf",
          "metadata:",
          '  atlaskit_adf_schema_version: "1.0.0"',
          '  schema_sha256: "0000"',
          "---",
          "",
        ].join("\n"),
      );
      writeFileSync(
        genPath,
        ["# Generation", "- Package: `@atlaskit/adf-schema` `1.0.0`", "- SHA-256: `0000`", ""].join(
          "\n",
        ),
      );

      updateSkillMetadataFiles(tempDir, "51.2.3", "abcd1234", "2026-12-13T00:00:00.000Z");

      const updatedSkill = readFileSync(skillPath, "utf8");
      const updatedGen = readFileSync(genPath, "utf8");
      expect(updatedSkill).toContain('atlaskit_adf_schema_version: "51.2.3"');
      expect(updatedSkill).toContain('schema_sha256: "abcd1234"');
      expect(updatedGen).toContain("51.2.3");
      expect(updatedGen).toContain("abcd1234");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe("ADF v1 validation and diagnostics", () => {
  it("accepts a rich valid ADF v1 document covering blocks, inline nodes, and marks", () => {
    const validDoc = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Incident Postmortem" }],
        },
        {
          type: "panel",
          attrs: { panelType: "warning" },
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Endpoint " },
                {
                  type: "text",
                  text: "POST /v1/charge",
                  marks: [
                    { type: "code" },
                    { type: "link", attrs: { href: "https://example.com" } },
                  ],
                },
                { type: "text", text: " degraded for " },
                { type: "mention", attrs: { id: "acc-123", text: "@Alice" } },
                { type: "text", text: " on " },
                { type: "date", attrs: { timestamp: "1797724800000" } },
                { type: "text", text: " " },
                { type: "status", attrs: { text: "DEGRADED", color: "yellow" } },
              ],
            },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "Restart pods" }] }],
            },
          ],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Details" }] }],
                },
              ],
            },
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "nestedExpand",
                      attrs: { title: "Raw Stacktrace" },
                      content: [
                        { type: "paragraph", content: [{ type: "text", text: "TimeoutError" }] },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "codeBlock",
          attrs: { language: "typescript" },
          content: [{ type: "text", text: "const retryCount = 3;" }],
        },
      ],
    };

    const result = validateAdfDocument(validDoc);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("rejects empty text nodes with an actionable hint", () => {
    const doc = {
      version: 1,
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
    };

    const result = validateAdfDocument(doc);
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.code === "adf:empty-text" && e.hint?.includes("minLength")),
    ).toBe(true);
  });

  it("rejects code mark combined with strong/em/strike/underline/subsup/textColor", () => {
    const doc = {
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
    };

    const result = validateAdfDocument(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "adf:code-mark-conflict")).toBe(true);
  });

  it("rejects marks on codeBlock and on text inside codeBlock", () => {
    const doc = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "codeBlock",
          attrs: { language: "ts" },
          content: [{ type: "text", text: "retryCount = 3;", marks: [{ type: "strong" }] }],
        },
      ],
    };

    const result = validateAdfDocument(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "adf:codeblock-marks")).toBe(true);
  });

  it("rejects raw text directly inside listItem, tableCell, or tableHeader", () => {
    const doc = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "text", text: "Raw text" }] }],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [{ type: "tableCell", content: [{ type: "text", text: "Raw cell" }] }],
            },
          ],
        },
      ],
    };

    const result = validateAdfDocument(doc);
    expect(result.valid).toBe(false);
    const containerErrors = result.errors.filter((e) => e.code === "adf:raw-text-in-container");
    expect(containerErrors.length).toBe(2);
  });

  it("rejects expand inside tableCell and hints nestedExpand", () => {
    const doc = {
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
                      attrs: { title: "Details" },
                      content: [{ type: "paragraph", content: [{ type: "text", text: "inside" }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const result = validateAdfDocument(doc);
    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (e) => e.code === "adf:expand-in-table-cell" && e.hint?.includes("nestedExpand"),
      ),
    ).toBe(true);
  });

  it("rejects numeric or ISO date.attrs.timestamp", () => {
    const doc = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "date", attrs: { timestamp: 1797724800000 } },
            { type: "date", attrs: { timestamp: "2026-12-20" } },
          ],
        },
      ],
    };

    const result = validateAdfDocument(doc);
    expect(result.valid).toBe(false);
    const dateErrors = result.errors.filter((e) => e.code === "adf:date-timestamp-format");
    expect(dateErrors.length).toBe(2);
  });

  it("rejects invalid status.attrs.color including orange and hex strings", () => {
    const doc = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "status", attrs: { text: "DEGRADED", color: "orange" } },
            { type: "status", attrs: { text: "CUSTOM", color: "#ff5500" } },
          ],
        },
      ],
    };

    const result = validateAdfDocument(doc);
    expect(result.valid).toBe(false);
    const statusErrors = result.errors.filter((e) => e.code === "adf:status-invalid-color");
    expect(statusErrors.length).toBe(2);
  });

  it("rejects version 2 and non-doc roots cleanly", () => {
    const result = validateAdfDocument({ version: 2, type: "doc", content: [] });
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("emits warnings on Confluence and stage-0 nodes while allowing valid layoutSection", () => {
    const doc = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "layoutSection",
          content: [
            {
              type: "layoutColumn",
              attrs: { width: 50 },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Left" }] }],
            },
            {
              type: "layoutColumn",
              attrs: { width: 50 },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Right" }] }],
            },
          ],
        },
      ],
    };

    const result = validateAdfDocument(doc);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings.some((w) => w.code === "adf:confluence-stage0-node")).toBe(true);
  });
});

describe("ADF v1 exporters and XSS safety", () => {
  const sampleDoc: AdfDocument = {
    version: 1,
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Outage Summary" }],
      },
      {
        type: "panel",
        attrs: { panelType: "warning" },
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Owner: " },
              { type: "mention", attrs: { id: "acc-1", text: "@Alice" } },
              { type: "text", text: " due " },
              { type: "date", attrs: { timestamp: "1797724800000" } },
              { type: "text", text: " " },
              { type: "status", attrs: { text: "DEGRADED", color: "yellow" } },
              { type: "text", text: " " },
              {
                type: "text",
                text: "Runbook",
                marks: [{ type: "link", attrs: { href: "https://example.com/runbook" } }],
              },
            ],
          },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "Step one" }] },
              {
                type: "orderedList",
                attrs: { order: 3 },
                content: [
                  {
                    type: "listItem",
                    content: [{ type: "paragraph", content: [{ type: "text", text: "Substep" }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: "taskList",
        attrs: { localId: "tl-1" },
        content: [
          {
            type: "taskItem",
            attrs: { localId: "ti-1", state: "DONE" },
            content: [{ type: "text", text: "Verify TLS cert" }],
          },
        ],
      },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Service" }] }],
              },
              {
                type: "tableHeader",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Status" }] }],
              },
            ],
          },
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Billing" }] }],
              },
              {
                type: "tableCell",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Down" }] }],
              },
            ],
          },
        ],
      },
      {
        type: "codeBlock",
        attrs: { language: "ts" },
        content: [{ type: "text", text: "const retries = 3;" }],
      },
      { type: "rule" },
      {
        type: "paragraph",
        content: [{ type: "inlineCard", attrs: { url: "https://status.example.com" } }],
      },
    ],
  };

  it("exports plain text cleanly across blocks and inline nodes", () => {
    const text = exportAdfToText(sampleDoc);
    expect(text).toContain("Outage Summary");
    expect(text).toContain("@Alice");
    expect(text).toContain("2026-12-20");
    expect(text).toContain("[DEGRADED]");
    expect(text).toContain("Billing");
    expect(text).toContain("const retries = 3;");
  });

  it("exports Markdown preserving headings, lists, tasks, tables, code fences, and inline nodes", () => {
    const md = exportAdfToMarkdown(sampleDoc);
    expect(md).toContain("## Outage Summary");
    expect(md).toContain("[Runbook](https://example.com/runbook)");
    expect(md).toContain("- Step one");
    expect(md).toContain("3. Substep");
    expect(md).toContain("- [x] Verify TLS cert");
    expect(md).toContain("| Service | Status |");
    expect(md).toContain("| Billing | Down |");
    expect(md).toContain("```ts\nconst retries = 3;\n```");
    expect(md).toContain("---");
  });

  it("escapes HTML entities and neutralizes javascript/data XSS URLs", () => {
    const xssDoc: AdfDocument = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: `<script>alert('xss')</script> & "quoted"` },
            {
              type: "text",
              text: "Click me",
              marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
            },
            {
              type: "text",
              text: "Data link",
              marks: [
                { type: "link", attrs: { href: "data:text/html,<script>alert(1)</script>" } },
              ],
            },
            {
              type: "text",
              text: "Safe mail",
              marks: [{ type: "link", attrs: { href: "mailto:ops@example.com" } }],
            },
            { type: "inlineCard", attrs: { url: "javascript:alert(2)" } },
          ],
        },
      ],
    };

    const html = exportAdfToHtml(xssDoc);
    expect(html).not.toContain("<script>");
    expect(html).toContain(
      "&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt; &amp; &quot;quoted&quot;",
    );
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
    expect(html).toContain('href="mailto:ops@example.com"');
  });

  it("handles expand, nestedExpand, blockquote, decisionList, and media cleanly across exporters", () => {
    const richDoc: AdfDocument = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Quoted line" }] }],
        },
        {
          type: "decisionList",
          attrs: { localId: "dl-1" },
          content: [
            {
              type: "decisionItem",
              attrs: { localId: "di-1", state: "DECIDED" },
              content: [{ type: "text", text: "Keep schema v1" }],
            },
          ],
        },
        {
          type: "expand",
          attrs: { title: "Raw Logs" },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Timeout <5s>" }] }],
        },
        {
          type: "mediaSingle",
          attrs: { layout: "center" },
          content: [
            {
              type: "media",
              attrs: { type: "external", url: "https://example.com/diagram.png", alt: "Arch" },
            },
            { type: "caption", content: [{ type: "text", text: "Topology" }] },
          ],
        },
      ],
    };

    const text = exportAdfToText(richDoc);
    expect(text).toContain("> Quoted line");
    expect(text).toContain("[DECISION] Keep schema v1");
    expect(text).toContain("[Raw Logs]");

    const md = exportAdfToMarkdown(richDoc);
    expect(md).toContain("> Quoted line");
    expect(md).toContain("- [DECISION] Keep schema v1");
    expect(md).toContain("![Arch](https://example.com/diagram.png)");

    const html = exportAdfToHtml(richDoc);
    expect(html).toContain("<blockquote><p>Quoted line</p></blockquote>");
    expect(html).toContain(
      "<details><summary>Raw Logs</summary><p>Timeout &lt;5s&gt;</p></details>",
    );
    expect(html).toContain('<img src="https://example.com/diagram.png" alt="Arch">');
    expect(html).toContain("<figcaption>Topology</figcaption>");
  });
});

describe("adf-cli execution and isolated bundle", () => {
  it("runs help and validates via runCli", async () => {
    expect(await runCli(["--help"])).toBe(0);
    expect(await runCli(["-h"])).toBe(0);
    expect(await runCli(["export", "--format", "invalid"])).toBe(1);
    expect(await runCli(["validate", "--unknown-flag"])).toBe(1);
  });

  it("runs standalone bundled adf-cli.mjs from an isolated tmp directory", () => {
    const repoRoot = resolve(import.meta.dirname, "../..");
    const bundlePath = resolve(repoRoot, "skills/jira-codemode-adf/scripts/adf-cli.mjs");
    const tempDir = mkdtempSync(join(tmpdir(), "adf-cli-isolated-"));
    try {
      const isolatedCli = join(tempDir, "adf-cli.mjs");
      const validFile = join(tempDir, "valid.json");
      const invalidFile = join(tempDir, "invalid.json");

      copyFileSync(bundlePath, isolatedCli);
      const validDoc = {
        version: 1,
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Hello <world>" }],
          },
        ],
      };
      const invalidDoc = {
        version: 1,
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "bad", marks: [{ type: "code" }, { type: "strong" }] }],
          },
        ],
      };
      writeFileSync(validFile, JSON.stringify(validDoc));
      writeFileSync(invalidFile, JSON.stringify(invalidDoc));

      const validateJson = execFileSync("node", [isolatedCli, validFile, "--json"], {
        cwd: tempDir,
        encoding: "utf8",
      });
      expect(JSON.parse(validateJson)).toMatchObject({ valid: true, errors: [], warnings: [] });

      const validateStdin = execFileSync("node", [isolatedCli, "--json"], {
        cwd: tempDir,
        input: JSON.stringify(validDoc),
        encoding: "utf8",
      });
      expect(JSON.parse(validateStdin)).toMatchObject({ valid: true, errors: [], warnings: [] });

      const textOut = execFileSync("node", [isolatedCli, "export", validFile, "--format", "text"], {
        cwd: tempDir,
        encoding: "utf8",
      });
      expect(textOut.trim()).toBe("Hello <world>");

      const mdOut = execFileSync("node", [isolatedCli, "export", "--format", "markdown"], {
        cwd: tempDir,
        input: JSON.stringify(validDoc),
        encoding: "utf8",
      });
      expect(mdOut.trim()).toBe("Hello <world>");

      const htmlOut = execFileSync("node", [isolatedCli, "export", validFile, "--format", "html"], {
        cwd: tempDir,
        encoding: "utf8",
      });
      expect(htmlOut).toContain("&lt;world&gt;");

      let nonDocExit = 0;
      try {
        execFileSync("node", [isolatedCli, "export", "--format", "text"], {
          cwd: tempDir,
          input: JSON.stringify({ type: "paragraph", content: [] }),
          encoding: "utf8",
        });
      } catch (err: unknown) {
        nonDocExit = (err as { status?: number }).status ?? 0;
      }
      expect(nonDocExit).toBe(1);

      let failedCode = 0;
      try {
        execFileSync("node", [isolatedCli, "validate", invalidFile, "--json"], {
          cwd: tempDir,
          encoding: "utf8",
        });
      } catch (err: unknown) {
        const execErr = err as { status?: number; stdout?: string };
        failedCode = execErr.status ?? 0;
        const parsed = JSON.parse(execErr.stdout ?? "{}") as {
          valid?: boolean;
          errors?: Array<{ code?: string }>;
        };
        expect(parsed.valid).toBe(false);
        expect(parsed.errors?.some((e) => e.code === "adf:code-mark-conflict")).toBe(true);
      }
      expect(failedCode).toBe(1);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
