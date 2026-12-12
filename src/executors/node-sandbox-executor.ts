import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import type {
  ConnectorBinding,
  ExecuteOptions,
  ExecuteResult,
  Executor,
  ResolvedProvider,
} from "@cloudflare/codemode";

/** Configuration options for {@link NodeSandboxExecutor}. */
export interface NodeSandboxOptions {
  /** Maximum execution wall-clock time in milliseconds before SIGKILL. Defaults to 30000. */
  timeoutMs?: number;
  /** Maximum V8 old-space heap size in megabytes for the child process. Defaults to 256. */
  maxMemoryMb?: number;
  /** Optional explicit path to the sandbox runner entrypoint. */
  runnerPath?: string;
}

interface SandboxProviderSpec {
  name: string;
  prelude?: string;
  knownTools: string[];
}

interface RpcCallMessage {
  type: "rpc-call";
  id: number;
  provider: string;
  tool: string;
  argsJson: string;
}

interface ExecutionResultMessage {
  type: "result";
  hasResult?: boolean;
  resultJson?: string;
  error?: string;
  logs?: string[];
}

type RunnerMessage = RpcCallMessage | ExecutionResultMessage;

type ToolFn = (...args: unknown[]) => Promise<unknown>;

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_MEMORY_MB = 256;
const MAX_STDIO_BUFFER_BYTES = 64 * 1024;
const BINARY_TAG = "__codemode_binary_v1__";
const CONNECTOR_CONTROL_KEY = "__codemode_control__";
const PAUSE_SENTINEL_LITERAL = "__CODEMODE_PAUSE__";
const LATE_CALL_MESSAGE =
  "The code execution finished before this tool call settled. Await every tool call before returning.";

const VALID_IDENTIFIER = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;

const RESERVED_PROVIDER_NAMES = new Set([
  "__dispatchers",
  "__connectors",
  "__logs",
  "Promise",
  "Error",
  "console",
  "setTimeout",
  "clearTimeout",
  "structuredClone",
  "URLSearchParams",
  "btoa",
  "atob",
  "globalThis",
  "JSON",
  "Array",
  "Object",
  "Map",
  "Set",
  "Date",
  "Math",
  "RegExp",
]);

const JS_RESERVED_WORDS = new Set([
  "abstract",
  "arguments",
  "await",
  "boolean",
  "break",
  "byte",
  "case",
  "catch",
  "char",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "double",
  "else",
  "enum",
  "eval",
  "export",
  "extends",
  "false",
  "final",
  "finally",
  "float",
  "for",
  "function",
  "goto",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "int",
  "interface",
  "let",
  "long",
  "native",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "short",
  "static",
  "super",
  "switch",
  "synchronized",
  "this",
  "throw",
  "throws",
  "transient",
  "true",
  "try",
  "typeof",
  "undefined",
  "var",
  "void",
  "volatile",
  "while",
  "with",
  "yield",
]);

function sanitizeToolName(name: string): string {
  if (!name) return "_";
  let sanitized = name.replace(/[-.\s]/g, "_").replace(/[^a-zA-Z0-9_$]/g, "");
  if (!sanitized) return "_";
  if (/^[0-9]/.test(sanitized)) sanitized = `_${sanitized}`;
  if (JS_RESERVED_WORDS.has(sanitized)) sanitized = `${sanitized}_`;
  return sanitized;
}

function encodeCodemodeValue(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return { [BINARY_TAG]: "Uint8Array", data: Buffer.from(value).toString("base64") };
  }
  if (value instanceof ArrayBuffer) {
    return {
      [BINARY_TAG]: "ArrayBuffer",
      data: Buffer.from(new Uint8Array(value)).toString("base64"),
    };
  }
  if (ArrayBuffer.isView(value)) {
    const view = value as ArrayBufferView;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    return { [BINARY_TAG]: "ArrayBufferView", data: Buffer.from(bytes).toString("base64") };
  }
  return value;
}

function decodeCodemodeValue(value: unknown): unknown {
  if (!value || typeof value !== "object" || !Object.hasOwn(value, BINARY_TAG)) {
    return value;
  }
  const encoded = value as Record<string, unknown>;
  if (typeof encoded.data !== "string") return value;
  const bytes = new Uint8Array(Buffer.from(encoded.data, "base64"));
  if (encoded[BINARY_TAG] === "ArrayBuffer") {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  return bytes;
}

function stringifyForCodemode(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, nested) => encodeCodemodeValue(nested));
}

function parseForCodemode(json: string): unknown {
  return JSON.parse(json, (_key, nested) => decodeCodemodeValue(nested));
}

function stripCodeFences(code: string): string {
  const match = code.match(/^```(?:js|javascript|typescript|ts|tsx|jsx)?\s*\n([\s\S]*?)```\s*$/);
  return match?.[1] ?? code;
}

function stripTrailingSemicolon(source: string): string {
  return source.trim().replace(/;+$/, "").trim();
}

function canCompileAsScript(source: string): boolean {
  try {
    new vm.Script(source);
    return true;
  } catch {
    return false;
  }
}

function skipStringLiteral(source: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === quote) return i;
    i++;
  }
  return source.length - 1;
}

function skipTemplateLiteral(source: string, start: number): number {
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "`") return i;
    if (ch === "$" && source[i + 1] === "{") {
      const closeBrace = findMatchingDelimiter(source, i + 1, "{", "}");
      i = closeBrace + 1;
      continue;
    }
    i++;
  }
  return source.length - 1;
}

function findMatchingDelimiter(source: string, start: number, open: string, close: string): number {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === "'" || ch === '"') {
      i = skipStringLiteral(source, i, ch);
      continue;
    }
    if (ch === "`") {
      i = skipTemplateLiteral(source, i);
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      const nl = source.indexOf("\n", i + 2);
      i = nl === -1 ? source.length - 1 : nl;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length - 1 : end + 1;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return source.length - 1;
}

function skipLeadingTrivia(source: string): string {
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      const nl = source.indexOf("\n", i + 2);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    break;
  }
  return source.slice(i);
}

function unwrapOuterParens(source: string): string {
  let current = source.trim();
  while (current.startsWith("(")) {
    const matchIdx = findMatchingDelimiter(current, 0, "(", ")");
    if (matchIdx !== current.length - 1) break;
    current = current.slice(1, -1).trim();
  }
  return current;
}

function isBareArrowOrFunctionExpression(source: string): boolean {
  const unwrapped = unwrapOuterParens(skipLeadingTrivia(source));
  if (!canCompileAsScript(`(\n${unwrapped}\n)`)) return false;

  if (/^(?:async\s+)?[a-zA-Z_$][a-zA-Z0-9_$]*\s*=>/.test(unwrapped)) {
    const arrowIdx = unwrapped.indexOf("=>");
    const afterArrow = unwrapped.slice(arrowIdx + 2).trimStart();
    if (!afterArrow.startsWith("{")) return true;
    const bodyStart = unwrapped.indexOf("{", arrowIdx + 2);
    return findMatchingDelimiter(unwrapped, bodyStart, "{", "}") === unwrapped.length - 1;
  }

  let paramStart = -1;
  if (unwrapped.startsWith("(")) {
    paramStart = 0;
  } else if (/^async\s*\(/.test(unwrapped)) {
    paramStart = unwrapped.indexOf("(");
  }

  if (paramStart !== -1) {
    const paramEnd = findMatchingDelimiter(unwrapped, paramStart, "(", ")");
    const afterParams = unwrapped.slice(paramEnd + 1).trimStart();
    if (!afterParams.startsWith("=>")) return false;
    const arrowOffset = unwrapped.indexOf("=>", paramEnd + 1);
    const afterArrow = unwrapped.slice(arrowOffset + 2).trimStart();
    if (!afterArrow.startsWith("{")) return true;
    const bodyStart = unwrapped.indexOf("{", arrowOffset + 2);
    return findMatchingDelimiter(unwrapped, bodyStart, "{", "}") === unwrapped.length - 1;
  }

  if (/^(?:async\s+)?function(?:\s*[a-zA-Z_$][a-zA-Z0-9_$]*)?\s*\(/.test(unwrapped)) {
    const parenIdx = unwrapped.indexOf("(");
    const parenEnd = findMatchingDelimiter(unwrapped, parenIdx, "(", ")");
    const bodyStart = unwrapped.indexOf("{", parenEnd + 1);
    if (bodyStart === -1) return false;
    return findMatchingDelimiter(unwrapped, bodyStart, "{", "}") === unwrapped.length - 1;
  }

  return false;
}

function findTopLevelStatementStarts(source: string): number[] {
  const starts: number[] = [0];
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let pendingBreak = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "'" || ch === '"') {
      if (pendingBreak) {
        starts.push(i);
        pendingBreak = false;
      }
      i = skipStringLiteral(source, i, ch);
      continue;
    }
    if (ch === "`") {
      if (pendingBreak) {
        starts.push(i);
        pendingBreak = false;
      }
      i = skipTemplateLiteral(source, i);
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      const nl = source.indexOf("\n", i + 2);
      i = nl === -1 ? source.length - 1 : nl;
      if (parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) pendingBreak = true;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length - 1 : end + 1;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r") continue;
    if (ch === "\n") {
      if (parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) pendingBreak = true;
      continue;
    }
    if (ch === ";" && parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) {
      pendingBreak = true;
      continue;
    }

    if (pendingBreak) {
      starts.push(i);
      pendingBreak = false;
    }

    if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;
    else if (ch === "[") bracketDepth++;
    else if (ch === "]" && bracketDepth > 0) bracketDepth--;
  }

  return starts;
}

function normalizeCode(code: string): string {
  const trimmed = stripCodeFences(code.trim()).trim();
  if (!trimmed) return "async () => {}";

  const exportDefaultMatch = trimmed.match(/^export\s+default\s+([\s\S]+)$/);
  if (exportDefaultMatch?.[1]) {
    const inner = exportDefaultMatch[1].trim();
    if (/^(?:async\s+)?function\s*\(/.test(inner)) {
      return `async () => {\nreturn (${stripTrailingSemicolon(inner)})();\n}`;
    }
    return normalizeCode(inner);
  }

  const noSemi = stripTrailingSemicolon(trimmed);
  if (isBareArrowOrFunctionExpression(noSemi)) {
    return unwrapOuterParens(skipLeadingTrivia(noSemi));
  }

  if (canCompileAsScript(`(async () => (\n${noSemi}\n))`)) {
    return `async () => {\nreturn (\n${noSemi}\n);\n}`;
  }

  const starts = findTopLevelStatementStarts(trimmed);
  if (starts.length === 1) {
    const fnMatch = trimmed.match(/^(?:async\s+)?function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/);
    if (fnMatch?.[1]) {
      const candidate = `async () => {\n${trimmed}\nreturn ${fnMatch[1]}();\n}`;
      if (canCompileAsScript(`(${candidate})`)) return candidate;
    }
  }

  for (let idx = starts.length - 1; idx >= 0; idx--) {
    const start = starts[idx] ?? 0;
    const prefix = trimmed.slice(0, start);
    const tail = stripTrailingSemicolon(trimmed.slice(start));
    if (!tail || /^(?:async\s+)?function\b|^class\b/.test(tail)) continue;
    if (prefix.trim() && !canCompileAsScript(`async () => {\n${prefix}\n}`)) continue;
    const candidate = `async () => {\n${prefix}return (\n${tail}\n);\n}`;
    if (canCompileAsScript(`(${candidate})`)) return candidate;
  }

  return `async () => {\n${trimmed}\n}`;
}

function resolveDefaultRunnerPath(): string | null {
  const currentFile = fileURLToPath(import.meta.url);
  const currentDir = dirname(currentFile);
  const candidates = currentFile.endsWith(".ts")
    ? [
        resolve(currentDir, "sandbox-runner.ts"),
        resolve(currentDir, "sandbox-runner.js"),
        resolve(currentDir, "../../dist/sandbox-runner.js"),
      ]
    : [
        resolve(currentDir, "sandbox-runner.js"),
        resolve(currentDir, "../sandbox-runner.js"),
        resolve(currentDir, "sandbox-runner.ts"),
      ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function buildRunnerSpawnArgs(runnerPath: string, maxMemoryMb: number): string[] {
  const permissionFlag = process.allowedNodeEnvironmentFlags.has("--permission")
    ? "--permission"
    : "--experimental-permission";

  const args = [
    permissionFlag,
    `--allow-fs-read=${runnerPath}`,
    `--max-old-space-size=${maxMemoryMb}`,
  ];

  if (
    runnerPath.endsWith(".ts") &&
    process.allowedNodeEnvironmentFlags.has("--experimental-strip-types")
  ) {
    args.push("--experimental-strip-types");
  }

  args.push(runnerPath);
  return args;
}

function appendBounded(current: string, chunk: Buffer): string {
  if (current.length >= MAX_STDIO_BUFFER_BYTES) return current;
  const next = current + chunk.toString("utf8");
  return next.slice(0, MAX_STDIO_BUFFER_BYTES);
}

interface PreparedDispatch {
  providerSpecs: SandboxProviderSpec[];
  dispatchMap: Map<string, Map<string, ToolFn>>;
}

function validateAndPrepareProviders(
  providersOrFns: ResolvedProvider[] | Record<string, ToolFn>,
  connectors: ConnectorBinding[],
): PreparedDispatch | ExecuteResult {
  const providers: ResolvedProvider[] = Array.isArray(providersOrFns)
    ? providersOrFns
    : [{ name: "codemode", fns: providersOrFns }];

  const seenNames = new Set<string>();
  for (const provider of providers) {
    if (RESERVED_PROVIDER_NAMES.has(provider.name)) {
      return { result: undefined, error: `Provider name "${provider.name}" is reserved` };
    }
    if (!VALID_IDENTIFIER.test(provider.name)) {
      return {
        result: undefined,
        error: `Provider name "${provider.name}" is not a valid JavaScript identifier`,
      };
    }
    if (seenNames.has(provider.name)) {
      return { result: undefined, error: `Duplicate provider name "${provider.name}"` };
    }
    seenNames.add(provider.name);
  }

  for (const connector of connectors) {
    if (RESERVED_PROVIDER_NAMES.has(connector.name)) {
      return { result: undefined, error: `Connector name "${connector.name}" is reserved` };
    }
    if (!VALID_IDENTIFIER.test(connector.name)) {
      return {
        result: undefined,
        error: `Connector name "${connector.name}" is not a valid JavaScript identifier`,
      };
    }
    if (seenNames.has(connector.name)) {
      return {
        result: undefined,
        error: `Duplicate name "${connector.name}" (connector clashes with provider)`,
      };
    }
    seenNames.add(connector.name);
  }

  const providerSpecs: SandboxProviderSpec[] = [];
  const dispatchMap = new Map<string, Map<string, ToolFn>>();

  for (const provider of providers) {
    const toolMap = new Map<string, ToolFn>();
    const sanitizedOrigins = new Map<string, string>();
    for (const [rawName, fn] of Object.entries(provider.fns)) {
      const sanitized = sanitizeToolName(rawName);
      const existing = sanitizedOrigins.get(sanitized);
      if (existing && existing !== rawName) {
        return {
          result: undefined,
          error: `Tool names "${existing}" and "${rawName}" both sanitize to "${sanitized}" in provider "${provider.name}"`,
        };
      }
      sanitizedOrigins.set(sanitized, rawName);
      toolMap.set(sanitized, fn);
    }
    dispatchMap.set(provider.name, toolMap);
    providerSpecs.push({
      name: provider.name,
      prelude: provider.prelude,
      knownTools: [...toolMap.keys()],
    });
  }

  for (const connector of connectors) {
    const connectorFn: ToolFn = async (...args: unknown[]) => {
      const response = await connector.binding.callTool(
        String(args[0]),
        (args[1] as unknown[])?.[0],
      );
      if (response && typeof response === "object") {
        const record = response as Record<string, unknown>;
        if (record[CONNECTOR_CONTROL_KEY] === "pause") {
          throw new Error(PAUSE_SENTINEL_LITERAL);
        }
        if (record[CONNECTOR_CONTROL_KEY] === "error") {
          throw new Error(String(record.message ?? "Connector error"));
        }
      }
      return response;
    };
    const connectorMap = new Map<string, ToolFn>([["__callTool__", connectorFn]]);
    dispatchMap.set(connector.name, connectorMap);
    providerSpecs.push({
      name: connector.name,
      knownTools: [],
    });
  }

  return { providerSpecs, dispatchMap };
}

/**
 * Executes untrusted LLM-generated JavaScript inside an isolated Node.js child process
 * constrained by the Node 22+ Permission Model (`--permission`), an empty environment (`env: {}`),
 * a V8 heap cap, and an inner `vm.createContext` compartment.
 */
export class NodeSandboxExecutor implements Executor {
  readonly #timeoutMs: number;
  readonly #maxMemoryMb: number;
  readonly #customRunnerPath: string | undefined;

  constructor(options: NodeSandboxOptions = {}) {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError("NodeSandboxOptions.timeoutMs must be a positive finite number");
    }

    const maxMemoryMb = options.maxMemoryMb ?? DEFAULT_MAX_MEMORY_MB;
    if (!Number.isFinite(maxMemoryMb) || maxMemoryMb < 16) {
      throw new RangeError("NodeSandboxOptions.maxMemoryMb must be at least 16");
    }

    this.#timeoutMs = Math.floor(timeoutMs);
    this.#maxMemoryMb = Math.floor(maxMemoryMb);
    this.#customRunnerPath = options.runnerPath;
  }

  async execute(
    code: string,
    providersOrFns: ResolvedProvider[] | Record<string, ToolFn>,
    options?: ExecuteOptions,
  ): Promise<ExecuteResult> {
    const runnerPath = this.#customRunnerPath
      ? resolve(this.#customRunnerPath)
      : resolveDefaultRunnerPath();
    if (!runnerPath || !existsSync(runnerPath)) {
      return {
        result: undefined,
        error: `Sandbox runner script not found${runnerPath ? `: ${runnerPath}` : ""}`,
      };
    }

    const connectors = options?.connectors ?? [];
    const prepared = validateAndPrepareProviders(providersOrFns, connectors);
    if (!("dispatchMap" in prepared)) return prepared;

    const normalizedCode = normalizeCode(code);
    return this.#runInSubprocess(runnerPath, normalizedCode, prepared);
  }

  #runInSubprocess(
    runnerPath: string,
    normalizedCode: string,
    prepared: PreparedDispatch,
  ): Promise<ExecuteResult> {
    const spawnArgs = buildRunnerSpawnArgs(runnerPath, this.#maxMemoryMb);
    const child = spawn(process.execPath, spawnArgs, {
      env: {},
      stdio: ["pipe", "pipe", "pipe", "ipc"],
      windowsHide: true,
    });

    child.stdin?.end();

    return new Promise((resolveResult) => {
      let settled = false;
      let gateClosed = false;
      let timedOut = false;
      let pendingResult: ExecuteResult | null = null;
      let stderrText = "";

      const finish = (outcome: ExecuteResult): void => {
        if (settled) return;
        settled = true;
        gateClosed = true;
        clearTimeout(timer);
        resolveResult(outcome);
      };

      const timer = setTimeout(() => {
        timedOut = true;
        gateClosed = true;
        child.kill("SIGKILL");
      }, this.#timeoutMs);

      child.stderr?.on("data", (chunk: Buffer) => {
        stderrText = appendBounded(stderrText, chunk);
      });

      child.on("message", (raw: unknown) => {
        if (typeof raw !== "object" || raw === null) return;
        const message = raw as Partial<RunnerMessage>;

        if (message.type === "rpc-call") {
          void this.#handleRpcCall(child, prepared.dispatchMap, message, () => gateClosed);
          return;
        }

        if (message.type === "result") {
          gateClosed = true;
          clearTimeout(timer);
          pendingResult = this.#decodeRunnerResult(message as ExecutionResultMessage);
        }
      });

      child.on("error", (err: Error) => {
        finish({
          result: undefined,
          error: `Sandbox process error: ${err.message}`,
          logs: [],
        });
      });

      child.on("close", (exitCode, signal) => {
        if (timedOut) {
          finish({
            result: undefined,
            error: `Execution timed out after ${this.#timeoutMs}ms`,
            logs: [],
          });
          return;
        }

        if (pendingResult) {
          finish(pendingResult);
          return;
        }

        const detail = stderrText.trim();
        const reason = signal
          ? `Sandbox terminated by signal ${signal}`
          : `Sandbox exited unexpectedly with code ${exitCode ?? "unknown"}`;
        finish({
          result: undefined,
          error: detail ? `${reason}: ${detail}` : reason,
          logs: [],
        });
      });

      child.send({
        type: "execute",
        code: normalizedCode,
        providers: prepared.providerSpecs,
      });
    });
  }

  #decodeRunnerResult(message: ExecutionResultMessage): ExecuteResult {
    const logs = Array.isArray(message.logs) ? message.logs.map(String) : [];
    if (message.error) {
      return {
        result: undefined,
        error: String(message.error),
        logs,
      };
    }

    if ("result" in message && message.result !== undefined) {
      return { result: (message as { result: unknown }).result, logs };
    }

    if (!message.hasResult || typeof message.resultJson !== "string") {
      return { result: undefined, logs };
    }

    try {
      return { result: parseForCodemode(message.resultJson), logs };
    } catch (err: unknown) {
      return {
        result: undefined,
        error: `Failed to deserialize sandbox result: ${err instanceof Error ? err.message : String(err)}`,
        logs,
      };
    }
  }

  async #handleRpcCall(
    child: ChildProcess,
    dispatchMap: Map<string, Map<string, ToolFn>>,
    message: Partial<RpcCallMessage>,
    isGateClosed: () => boolean,
  ): Promise<void> {
    if (typeof message.id !== "number") return;
    const id = message.id;

    const sendRpcReply = (payload: Record<string, unknown>): void => {
      if (isGateClosed() || !child.connected) return;
      try {
        child.send({ type: "rpc-result", id, ...payload });
      } catch {
        // IPC closed during shutdown
      }
    };

    if (isGateClosed()) {
      sendRpcReply({ ok: false, error: LATE_CALL_MESSAGE });
      return;
    }

    const providerName = typeof message.provider === "string" ? message.provider : "";
    const toolName = typeof message.tool === "string" ? message.tool : "";
    const providerMap = dispatchMap.get(providerName);
    if (!providerMap) {
      sendRpcReply({ ok: false, error: `Provider "${providerName}" not found` });
      return;
    }

    try {
      const parsedArgs =
        typeof message.argsJson === "string" && message.argsJson.length > 0
          ? parseForCodemode(message.argsJson)
          : [];
      const argList = Array.isArray(parsedArgs) ? parsedArgs : [parsedArgs];

      const connectorFn = providerMap.get("__callTool__");
      let value: unknown;
      if (connectorFn && !providerMap.has(toolName)) {
        value = await connectorFn(toolName, argList);
      } else {
        const fn = providerMap.get(toolName);
        if (!fn) {
          sendRpcReply({ ok: false, error: `Tool "${toolName}" not found` });
          return;
        }
        value = await fn(...argList);
      }

      if (isGateClosed()) {
        sendRpcReply({ ok: false, error: LATE_CALL_MESSAGE });
        return;
      }

      if (value === undefined) {
        sendRpcReply({ ok: true, hasValue: false });
        return;
      }

      const valueJson = stringifyForCodemode(value);
      if (valueJson === undefined) {
        sendRpcReply({ ok: true, hasValue: false });
        return;
      }
      sendRpcReply({ ok: true, hasValue: true, valueJson });
    } catch (err: unknown) {
      sendRpcReply({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
