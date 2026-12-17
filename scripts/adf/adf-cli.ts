import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { exportAdfToHtml } from "./exporters/to-html.js";
import { exportAdfToMarkdown } from "./exporters/to-markdown.js";
import { exportAdfToText } from "./exporters/to-text.js";
import {
  type AdfDocument,
  type AdfExportFormat,
  type AdfValidationResult,
  isPlainRecord,
} from "./types.js";
import { validateAdfDocument } from "./validate.js";

const USAGE_TEXT = [
  "Usage:",
  "  node adf-cli.mjs validate [file.json] [--json]",
  "  node adf-cli.mjs export [file.json] --format <text|markdown|html>",
  "  node adf-cli.mjs --help",
].join("\n");

function readInputJson(filePath?: string): unknown {
  const raw = filePath ? readFileSync(filePath, "utf8") : readFileSync(0, "utf8");
  return JSON.parse(raw);
}

function isExportDoc(value: unknown): value is AdfDocument {
  return isPlainRecord(value) && value.type === "doc";
}

function isExportFormat(value: string | undefined): value is AdfExportFormat {
  return value === "text" || value === "markdown" || value === "html";
}

function formatWithExporter(doc: AdfDocument, format: AdfExportFormat): string {
  switch (format) {
    case "text":
      return exportAdfToText(doc);
    case "markdown":
      return exportAdfToMarkdown(doc);
    case "html":
      return exportAdfToHtml(doc);
  }
}

function parseExportArgs(
  args: readonly string[],
): { filePath?: string; format: AdfExportFormat } | undefined {
  let filePath: string | undefined;
  let format: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === undefined) {
      continue;
    }
    if (arg === "--format") {
      format = args[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith("--format=")) {
      format = arg.slice("--format=".length);
      continue;
    }
    if (arg.startsWith("-")) {
      return undefined;
    }
    if (filePath !== undefined) {
      return undefined;
    }
    filePath = arg;
  }

  return isExportFormat(format) ? { filePath, format } : undefined;
}

function parseValidateArgs(
  args: readonly string[],
): { filePath?: string; json: boolean } | undefined {
  let filePath: string | undefined;
  let json = false;

  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg.startsWith("-")) {
      return undefined;
    }
    if (filePath !== undefined) {
      return undefined;
    }
    filePath = arg;
  }

  return { filePath, json };
}

function writeHumanValidationOutput(result: AdfValidationResult): void {
  for (const warning of result.warnings) {
    process.stderr.write(
      `Warning [${warning.code}] ${warning.path}: ${warning.message}${warning.hint ? ` (${warning.hint})` : ""}\n`,
    );
  }
  if (result.valid) {
    process.stdout.write("Valid ADF v1 document.\n");
    return;
  }
  for (const err of result.errors) {
    process.stderr.write(
      `Error [${err.code}] ${err.path}: ${err.message}${err.hint ? ` (${err.hint})` : ""}\n`,
    );
  }
}

function runExportCommand(args: readonly string[]): number {
  const parsed = parseExportArgs(args);
  if (!parsed) {
    process.stderr.write(`${USAGE_TEXT}\n`);
    return 1;
  }
  try {
    const input = readInputJson(parsed.filePath);
    if (!isExportDoc(input)) {
      process.stderr.write('Error: Input must be an ADF JSON object with type "doc".\n');
      return 1;
    }
    process.stdout.write(`${formatWithExporter(input, parsed.format)}\n`);
    return 0;
  } catch (error: unknown) {
    process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

function runValidateCommand(args: readonly string[]): number {
  const parsed = parseValidateArgs(args);
  if (!parsed) {
    process.stderr.write(`${USAGE_TEXT}\n`);
    return 1;
  }
  try {
    const input = readInputJson(parsed.filePath);
    const result = validateAdfDocument(input);
    if (parsed.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      writeHumanValidationOutput(result);
    }
    return result.valid ? 0 : 1;
  } catch (error: unknown) {
    process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

export async function runCli(argv: readonly string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE_TEXT}\n`);
    return 0;
  }

  const command = argv[0];
  if (command === "export") {
    return runExportCommand(argv.slice(1));
  }
  const validateArgs = command === "validate" ? argv.slice(1) : argv;
  return runValidateCommand(validateArgs);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
