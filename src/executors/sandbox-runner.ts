import vm from "node:vm";

interface SandboxProviderSpec {
  name: string;
  prelude?: string;
  knownTools: string[];
}

interface ExecuteRequestMessage {
  type: "execute";
  code: string;
  providers: SandboxProviderSpec[];
}

interface RpcResultMessage {
  type: "rpc-result";
  id: number;
  ok: boolean;
  hasValue?: boolean;
  valueJson?: string;
  error?: string;
}

type ParentToRunnerMessage = ExecuteRequestMessage | RpcResultMessage;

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
  logs: string[];
}

interface VmOutcome {
  ok: boolean;
  hasResult?: boolean;
  resultJson?: string;
  error?: string;
}

interface VmBridge {
  resolveRpc: (
    id: number,
    ok: boolean,
    hasValue: boolean,
    valueJson: string,
    error: string,
  ) => void;
  fireTimer: (id: number) => void;
  attachProvider: (name: string, knownToolsJson: string) => void;
  runCode: (code: string, preludesJson: string) => Promise<VmOutcome>;
}

const VM_BOOTSTRAP_SCRIPT = String.raw`
(function(emitLog, startRpc, scheduleHostTimer, cancelHostTimer, hostBtoa, hostAtob) {
  const __BINARY_TAG = "__codemode_binary_v1__";
  const pendingRpc = new Map();
  const pendingTimers = new Map();
  let nextRpcId = 0;
  let nextTimerId = 0;

  function bytesToBase64(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.byteLength; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength)));
    }
    return hostBtoa(binary);
  }

  function base64ToBytes(b64) {
    const binary = hostAtob(String(b64));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function encodeCodemodeValue(value) {
    if (value instanceof Uint8Array) {
      return { [__BINARY_TAG]: "Uint8Array", data: bytesToBase64(value) };
    }
    if (value instanceof ArrayBuffer) {
      return { [__BINARY_TAG]: "ArrayBuffer", data: bytesToBase64(new Uint8Array(value)) };
    }
    if (ArrayBuffer.isView(value)) {
      return {
        [__BINARY_TAG]: "ArrayBufferView",
        data: bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)),
      };
    }
    return value;
  }

  function decodeCodemodeValue(value) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, __BINARY_TAG)) {
      return value;
    }
    if (typeof value.data !== "string") return value;
    const bytes = base64ToBytes(value.data);
    if (value[__BINARY_TAG] === "ArrayBuffer") {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
    return bytes;
  }

  function stringifyCodemode(value) {
    return JSON.stringify(value, (_key, nested) => encodeCodemodeValue(nested));
  }

  function parseCodemode(json) {
    return JSON.parse(json, (_key, nested) => decodeCodemodeValue(nested));
  }

  function formatLogArg(value) {
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.stack || String(value);
    if (value === null || value === undefined || typeof value !== "object") return String(value);
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null || Array.isArray(value)) {
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    }
    return String(value);
  }

  const safeConsole = Object.freeze({
    log: (...args) => emitLog(args.map(formatLogArg).join(" ")),
    info: (...args) => emitLog(args.map(formatLogArg).join(" ")),
    debug: (...args) => emitLog(args.map(formatLogArg).join(" ")),
    warn: (...args) => emitLog("[warn] " + args.map(formatLogArg).join(" ")),
    error: (...args) => emitLog("[error] " + args.map(formatLogArg).join(" ")),
  });

  function cloneValue(value, seen = new WeakMap()) {
    if (value === null || typeof value !== "object") return value;
    if (seen.has(value)) return seen.get(value);
    if (value instanceof Date) return new Date(value.getTime());
    if (value instanceof RegExp) return new RegExp(value.source, value.flags);
    if (value instanceof ArrayBuffer) return value.slice(0);
    if (ArrayBuffer.isView(value)) {
      const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      return new value.constructor(copy.buffer);
    }
    if (value instanceof Map) {
      const out = new Map();
      seen.set(value, out);
      for (const [k, v] of value.entries()) {
        out.set(cloneValue(k, seen), cloneValue(v, seen));
      }
      return out;
    }
    if (value instanceof Set) {
      const out = new Set();
      seen.set(value, out);
      for (const item of value.values()) {
        out.add(cloneValue(item, seen));
      }
      return out;
    }
    if (Array.isArray(value)) {
      const out = new Array(value.length);
      seen.set(value, out);
      for (let i = 0; i < value.length; i++) {
        if (Object.hasOwn(value, i)) out[i] = cloneValue(value[i], seen);
      }
      return out;
    }
    const out = {};
    seen.set(value, out);
    for (const [key, nested] of Object.entries(value)) {
      out[key] = cloneValue(nested, seen);
    }
    return out;
  }

  class SandboxURLSearchParams {
    #entries = [];

    constructor(init) {
      if (init === undefined) return;
      if (typeof init === "string") {
        const clean = init.startsWith("?") ? init.slice(1) : init;
        if (!clean) return;
        for (const pair of clean.split("&")) {
          if (!pair) continue;
          const eqIdx = pair.indexOf("=");
          const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
          const rawVal = eqIdx === -1 ? "" : pair.slice(eqIdx + 1);
          this.#entries.push([
            decodeURIComponent(rawKey.replace(/\+/g, " ")),
            decodeURIComponent(rawVal.replace(/\+/g, " ")),
          ]);
        }
        return;
      }
      if (
        init !== null &&
        typeof init === "object" &&
        typeof init[Symbol.iterator] === "function"
      ) {
        for (const pair of init) {
          this.#entries.push([String(pair[0]), String(pair[1])]);
        }
        return;
      }
      if (typeof init === "object" && init !== null) {
        for (const [k, v] of Object.entries(init)) {
          this.#entries.push([String(k), String(v)]);
        }
      }
    }

    append(name, value) {
      this.#entries.push([String(name), String(value)]);
    }

    delete(name) {
      const key = String(name);
      this.#entries = this.#entries.filter(([k]) => k !== key);
    }

    get(name) {
      const key = String(name);
      const found = this.#entries.find(([k]) => k === key);
      return found ? found[1] : null;
    }

    getAll(name) {
      const key = String(name);
      return this.#entries.filter(([k]) => k === key).map(([, v]) => v);
    }

    has(name) {
      const key = String(name);
      return this.#entries.some(([k]) => k === key);
    }

    set(name, value) {
      const key = String(name);
      const val = String(value);
      let replaced = false;
      const next = [];
      for (const [k, v] of this.#entries) {
        if (k !== key) {
          next.push([k, v]);
          continue;
        }
        if (!replaced) {
          next.push([key, val]);
          replaced = true;
        }
      }
      if (!replaced) next.push([key, val]);
      this.#entries = next;
    }

    sort() {
      this.#entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    }

    entries() {
      return this.#entries.map(([k, v]) => [k, v])[Symbol.iterator]();
    }

    keys() {
      return this.#entries.map(([k]) => k)[Symbol.iterator]();
    }

    values() {
      return this.#entries.map(([, v]) => v)[Symbol.iterator]();
    }

    forEach(cb, thisArg) {
      for (const [k, v] of this.#entries) cb.call(thisArg, v, k, this);
    }

    [Symbol.iterator]() {
      return this.entries();
    }

    toString() {
      const encode = (s) =>
        encodeURIComponent(s)
          .replace(/%20/g, "+")
          .replace(/[!'()*~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
      return this.#entries.map(([k, v]) => encode(k) + "=" + encode(v)).join("&");
    }
  }

  function safeSetTimeout(fn, delayMs, ...args) {
    if (typeof fn !== "function") throw new TypeError("Callback must be a function");
    const id = nextTimerId++;
    pendingTimers.set(id, () => fn(...args));
    scheduleHostTimer(id, Number(delayMs) || 0);
    return id;
  }

  function safeClearTimeout(id) {
    const numId = Number(id);
    if (!pendingTimers.has(numId)) return;
    pendingTimers.delete(numId);
    cancelHostTimer(numId);
  }

  Object.defineProperties(globalThis, {
    console: { value: safeConsole, writable: false, configurable: false, enumerable: true },
    structuredClone: { value: (v) => cloneValue(v), writable: false, configurable: false, enumerable: true },
    URLSearchParams: { value: SandboxURLSearchParams, writable: false, configurable: false, enumerable: true },
    btoa: { value: (s) => String(hostBtoa(String(s))), writable: false, configurable: false, enumerable: true },
    atob: { value: (s) => String(hostAtob(String(s))), writable: false, configurable: false, enumerable: true },
    setTimeout: { value: safeSetTimeout, writable: false, configurable: false, enumerable: true },
    clearTimeout: { value: safeClearTimeout, writable: false, configurable: false, enumerable: true },
  });

  function resolveRpc(id, ok, hasValue, valueJson, error) {
    const entry = pendingRpc.get(id);
    if (!entry) return;
    pendingRpc.delete(id);
    if (!ok) {
      entry.reject(new Error(String(error || "RPC error")));
      return;
    }
    try {
      entry.resolve(hasValue ? parseCodemode(valueJson) : undefined);
    } catch (err) {
      entry.reject(err);
    }
  }

  function fireTimer(id) {
    const cb = pendingTimers.get(id);
    if (!cb) return;
    pendingTimers.delete(id);
    cb();
  }

  function rpcInvoke(providerName, toolName, args) {
    const id = nextRpcId++;
    return new Promise((resolve, reject) => {
      pendingRpc.set(id, { resolve, reject });
      let argsJson = "[]";
      try {
        argsJson = stringifyCodemode(args) ?? "[]";
      } catch (err) {
        pendingRpc.delete(id);
        reject(err);
        return;
      }
      startRpc(id, String(providerName), String(toolName), argsJson);
    });
  }

  function attachProvider(name, knownToolsJson) {
    const knownTools = new Set(JSON.parse(knownToolsJson));
    const proxy = new Proxy(
      {},
      {
        get: (target, prop) => {
          if (Object.prototype.hasOwnProperty.call(target, prop)) return target[prop];
          if (typeof prop !== "string") return undefined;
          if (prop === "then" && !knownTools.has("then")) return undefined;
          return (...args) => rpcInvoke(name, prop, args);
        },
      },
    );
    Object.defineProperty(globalThis, name, {
      value: proxy,
      writable: false,
      configurable: false,
      enumerable: true,
    });
  }

  async function runCode(code, preludesJson) {
    try {
      const preludes = JSON.parse(preludesJson);
      for (const prelude of preludes) {
        const preludeFn = new Function(prelude);
        preludeFn();
      }
      const entryFn = new Function("return (\n" + code + "\n)")();
      const value = await entryFn();
      if (value === undefined) {
        return { ok: true, hasResult: false, resultJson: "", error: "" };
      }
      const serialized = stringifyCodemode(value);
      if (serialized === undefined) {
        return { ok: true, hasResult: false, resultJson: "", error: "" };
      }
      return { ok: true, hasResult: true, resultJson: serialized, error: "" };
    } catch (err) {
      return {
        ok: false,
        hasResult: false,
        resultJson: "",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return { resolveRpc, fireTimer, attachProvider, runCode };
})
`;

function hardenRunnerGlobals(): void {
  Reflect.deleteProperty(globalThis, "fetch");
  Reflect.deleteProperty(globalThis, "WebSocket");
}

function sendToParent(
  message: RpcCallMessage | ExecutionResultMessage,
  onFlushed?: () => void,
): void {
  if (!process.connected || typeof process.send !== "function") {
    onFlushed?.();
    return;
  }
  process.send(message, undefined, undefined, () => {
    onFlushed?.();
  });
}

function createVmSession(): {
  bridge: VmBridge;
  logs: string[];
  clearAllTimers: () => void;
} {
  const logs: string[] = [];
  const activeTimers = new Map<number, ReturnType<typeof setTimeout>>();

  const context = vm.createContext(
    {},
    {
      codeGeneration: {
        strings: true,
        wasm: false,
      },
    },
  );

  const bootstrap = vm.runInContext(VM_BOOTSTRAP_SCRIPT, context) as (
    emitLog: (line: string) => void,
    startRpc: (id: number, provider: string, tool: string, argsJson: string) => void,
    scheduleHostTimer: (id: number, delayMs: number) => void,
    cancelHostTimer: (id: number) => void,
    hostBtoa: (text: string) => string,
    hostAtob: (b64: string) => string,
  ) => VmBridge;

  let bridge!: VmBridge;
  bridge = bootstrap(
    (line: string) => {
      logs.push(String(line));
    },
    (id: number, provider: string, tool: string, argsJson: string) => {
      sendToParent({
        type: "rpc-call",
        id,
        provider,
        tool,
        argsJson,
      });
    },
    (id: number, delayMs: number) => {
      const clampedDelay = Math.max(0, Math.min(delayMs, 2_147_483_647));
      const handle = setTimeout(() => {
        activeTimers.delete(id);
        bridge.fireTimer(id);
      }, clampedDelay);
      activeTimers.set(id, handle);
    },
    (id: number) => {
      const handle = activeTimers.get(id);
      if (handle === undefined) return;
      clearTimeout(handle);
      activeTimers.delete(id);
    },
    (text: string) => globalThis.btoa(text),
    (b64: string) => globalThis.atob(b64),
  );

  return {
    bridge,
    logs,
    clearAllTimers: () => {
      for (const handle of activeTimers.values()) {
        clearTimeout(handle);
      }
      activeTimers.clear();
    },
  };
}

function startRunner(): void {
  hardenRunnerGlobals();
  let activeBridge: VmBridge | null = null;
  let activeClearTimers: (() => void) | null = null;
  let executing = false;

  const finishWithResult = (message: ExecutionResultMessage): void => {
    activeClearTimers?.();
    activeClearTimers = null;
    sendToParent(message, () => {
      if (process.connected) process.disconnect();
    });
  };

  process.on("disconnect", () => {
    activeClearTimers?.();
    process.exit(0);
  });

  process.on("message", (raw: unknown) => {
    if (typeof raw !== "object" || raw === null) return;
    const msg = raw as Partial<ParentToRunnerMessage>;

    if (msg.type === "rpc-result") {
      if (!activeBridge || typeof msg.id !== "number") return;
      activeBridge.resolveRpc(
        msg.id,
        Boolean(msg.ok),
        Boolean(msg.hasValue),
        typeof msg.valueJson === "string" ? msg.valueJson : "",
        typeof msg.error === "string" ? msg.error : "",
      );
      return;
    }

    if (msg.type !== "execute" || executing) return;
    executing = true;

    const code = typeof msg.code === "string" ? msg.code : "async () => {}";
    const providers = Array.isArray(msg.providers) ? msg.providers : [];
    const session = createVmSession();
    activeBridge = session.bridge;
    activeClearTimers = session.clearAllTimers;

    try {
      const preludes: string[] = [];
      for (const provider of providers) {
        session.bridge.attachProvider(provider.name, JSON.stringify(provider.knownTools ?? []));
        if (provider.prelude) {
          preludes.push(provider.prelude);
        }
      }

      session.bridge
        .runCode(code, JSON.stringify(preludes))
        .then((outcome) => {
          if (!outcome.ok) {
            finishWithResult({
              type: "result",
              error: outcome.error ?? "Sandbox execution failed",
              logs: session.logs,
            });
            return;
          }
          finishWithResult({
            type: "result",
            hasResult: outcome.hasResult,
            resultJson: outcome.resultJson,
            logs: session.logs,
          });
        })
        .catch((err: unknown) => {
          finishWithResult({
            type: "result",
            error: err instanceof Error ? err.message : String(err),
            logs: session.logs,
          });
        });
    } catch (err: unknown) {
      finishWithResult({
        type: "result",
        error: err instanceof Error ? err.message : String(err),
        logs: session.logs,
      });
    }
  });
}

startRunner();
