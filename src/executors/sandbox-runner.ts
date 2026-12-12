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
  startRun: (code: string, preludesJson: string) => void;
}

const VM_BOOTSTRAP_SCRIPT = String.raw`
(function(emitLog, startRpc, scheduleHostTimer, cancelHostTimer, finishExecution) {
  const _ReflectApply = Reflect.apply;
  const _String = String;
  const _Number = Number;
  const _Error = Error;
  const _TypeError = TypeError;
  const _Map = Map;
  const _Set = Set;
  const _WeakMap = WeakMap;
  const _Date = Date;
  const _RegExp = RegExp;
  const _Promise = Promise;
  const _Proxy = Proxy;
  const _Function = Function;
  const _Uint8Array = Uint8Array;
  const _ArrayBuffer = ArrayBuffer;
  const _ArrayBufferIsView = ArrayBuffer.isView;
  const _Array = Array;
  const _ArrayIsArray = Array.isArray;
  const _ArrayPrototype = Array.prototype;
  const _ArrayMap = Array.prototype.map;
  const _ArrayJoin = Array.prototype.join;
  const _ArrayFilter = Array.prototype.filter;
  const _ArrayFind = Array.prototype.find;
  const _ArraySome = Array.prototype.some;
  const _ArraySort = Array.prototype.sort;
  const _ArrayPush = Array.prototype.push;
  const _ObjectPrototype = Object.prototype;
  const _ObjectHasOwn = Object.hasOwn;
  const _ObjectGetPrototypeOf = Object.getPrototypeOf;
  const _ObjectEntries = Object.entries;
  const _ObjectDefineProperty = Object.defineProperty;
  const _ObjectDefineProperties = Object.defineProperties;
  const _ObjectFreeze = Object.freeze;
  const _JsonStringify = JSON.stringify;
  const _JsonParse = JSON.parse;
  const _PromiseThen = Promise.prototype.then;
  const _PromiseResolve = Promise.resolve;
  const _MapGet = Map.prototype.get;
  const _MapSet = Map.prototype.set;
  const _MapHas = Map.prototype.has;
  const _MapDelete = Map.prototype.delete;
  const _MapEntries = Map.prototype.entries;
  const _SetHas = Set.prototype.has;
  const _SetAdd = Set.prototype.add;
  const _SetValues = Set.prototype.values;
  const _WeakMapGet = WeakMap.prototype.get;
  const _WeakMapSet = WeakMap.prototype.set;
  const _WeakMapHas = WeakMap.prototype.has;
  const _StringFromCharCode = String.fromCharCode;
  const _StringCharCodeAt = String.prototype.charCodeAt;
  const _StringReplace = String.prototype.replace;
  const _StringIndexOf = String.prototype.indexOf;
  const _StringStartsWith = String.prototype.startsWith;
  const _StringSlice = String.prototype.slice;
  const _StringSplit = String.prototype.split;
  const _RegExpTest = RegExp.prototype.test;
  const _DateGetTime = Date.prototype.getTime;
  const _ArrayBufferSlice = ArrayBuffer.prototype.slice;
  const _Uint8ArraySet = Uint8Array.prototype.set;
  const _MathMin = Math.min;
  const _MathMax = Math.max;
  const _encodeURIComponent = encodeURIComponent;
  const _decodeURIComponent = decodeURIComponent;
  const _B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const _B64_LOOKUP = new _Uint8Array(128);
  _B64_LOOKUP.fill(255);
  for (let i = 0; i < _B64_ALPHABET.length; i++) {
    _B64_LOOKUP[_ReflectApply(_StringCharCodeAt, _B64_ALPHABET, [i])] = i;
  }

  const __BINARY_TAG = "__codemode_binary_v1__";
  const pendingRpc = new _Map();
  const pendingTimers = new _Map();
  let nextRpcId = 0;
  let nextTimerId = 0;

  function sandboxBtoa(input) {
    const str = _String(input);
    const len = str.length;
    for (let i = 0; i < len; i++) {
      if (_ReflectApply(_StringCharCodeAt, str, [i]) > 0xff) {
        throw new _Error(
          "InvalidCharacterError: The string to be encoded contains characters outside of the Latin1 range.",
        );
      }
    }
    let out = "";
    for (let i = 0; i < len; i += 3) {
      const b0 = _ReflectApply(_StringCharCodeAt, str, [i]);
      const hasB1 = i + 1 < len;
      const hasB2 = i + 2 < len;
      const b1 = hasB1 ? _ReflectApply(_StringCharCodeAt, str, [i + 1]) : 0;
      const b2 = hasB2 ? _ReflectApply(_StringCharCodeAt, str, [i + 2]) : 0;
      const triplet = (b0 << 16) | (b1 << 8) | b2;
      out += _B64_ALPHABET[(triplet >>> 18) & 0x3f];
      out += _B64_ALPHABET[(triplet >>> 12) & 0x3f];
      out += hasB1 ? _B64_ALPHABET[(triplet >>> 6) & 0x3f] : "=";
      out += hasB2 ? _B64_ALPHABET[triplet & 0x3f] : "=";
    }
    return out;
  }

  function sandboxAtob(input) {
    const cleaned = _ReflectApply(_StringReplace, _String(input), [/[\t\n\f\r ]+/g, ""]);
    const len = cleaned.length;
    if (len === 0) return "";
    if (len % 4 === 1 || !_ReflectApply(_RegExpTest, /^[A-Za-z0-9+/]*={0,2}$/, [cleaned])) {
      throw new _Error("InvalidCharacterError: The string to be decoded is not correctly encoded.");
    }
    let out = "";
    for (let i = 0; i < len; i += 4) {
      const c0 = _ReflectApply(_StringCharCodeAt, cleaned, [i]);
      const c1 = _ReflectApply(_StringCharCodeAt, cleaned, [i + 1]);
      const c2 = _ReflectApply(_StringCharCodeAt, cleaned, [i + 2]);
      const c3 = _ReflectApply(_StringCharCodeAt, cleaned, [i + 3]);
      const v0 = c0 < 128 ? _B64_LOOKUP[c0] : 255;
      const v1 = c1 < 128 ? _B64_LOOKUP[c1] : 255;
      const v2 = c2 === 61 ? 0 : c2 < 128 ? _B64_LOOKUP[c2] : 255;
      const v3 = c3 === 61 ? 0 : c3 < 128 ? _B64_LOOKUP[c3] : 255;
      if (v0 === 255 || v1 === 255 || v2 === 255 || v3 === 255) {
        throw new _Error("InvalidCharacterError: The string to be decoded is not correctly encoded.");
      }
      if (c2 === 61 && i + 4 < len) {
        throw new _Error("InvalidCharacterError: The string to be decoded is not correctly encoded.");
      }
      if (c3 === 61 && i + 4 < len) {
        throw new _Error("InvalidCharacterError: The string to be decoded is not correctly encoded.");
      }
      if (c2 === 61 && c3 !== 61) {
        throw new _Error("InvalidCharacterError: The string to be decoded is not correctly encoded.");
      }
      const triplet = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
      out += _StringFromCharCode((triplet >>> 16) & 0xff);
      if (c2 !== 61) out += _StringFromCharCode((triplet >>> 8) & 0xff);
      if (c3 !== 61) out += _StringFromCharCode(triplet & 0xff);
    }
    return out;
  }

  function bytesToBase64(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.byteLength; i += chunkSize) {
      binary += _ReflectApply(
        _StringFromCharCode,
        null,
        bytes.subarray(i, _MathMin(i + chunkSize, bytes.byteLength)),
      );
    }
    return sandboxBtoa(binary);
  }

  function base64ToBytes(b64) {
    const binary = sandboxAtob(_String(b64));
    const bytes = new _Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = _ReflectApply(_StringCharCodeAt, binary, [i]);
    }
    return bytes;
  }

  function encodeCodemodeValue(value) {
    if (value instanceof _Uint8Array) {
      return { [__BINARY_TAG]: "Uint8Array", data: bytesToBase64(value) };
    }
    if (value instanceof _ArrayBuffer) {
      return { [__BINARY_TAG]: "ArrayBuffer", data: bytesToBase64(new _Uint8Array(value)) };
    }
    if (_ArrayBufferIsView(value)) {
      return {
        [__BINARY_TAG]: "ArrayBufferView",
        data: bytesToBase64(new _Uint8Array(value.buffer, value.byteOffset, value.byteLength)),
      };
    }
    return value;
  }

  function decodeCodemodeValue(value) {
    if (!value || typeof value !== "object" || !_ObjectHasOwn(value, __BINARY_TAG)) {
      return value;
    }
    if (typeof value.data !== "string") return value;
    const bytes = base64ToBytes(value.data);
    if (value[__BINARY_TAG] === "ArrayBuffer") {
      return _ReflectApply(_ArrayBufferSlice, bytes.buffer, [
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ]);
    }
    return bytes;
  }

  function stringifyCodemode(value) {
    return _JsonStringify(value, (_key, nested) => encodeCodemodeValue(nested));
  }

  function parseCodemode(json) {
    return _JsonParse(json, (_key, nested) => decodeCodemodeValue(nested));
  }

  function safeErrorMessage(err) {
    try {
      if (err instanceof _Error) {
        return _String(err.message || "Sandbox execution failed");
      }
      return _String(err);
    } catch {
      return "Sandbox execution failed";
    }
  }

  function formatLogArg(value) {
    if (typeof value === "string") return value;
    if (value instanceof _Error) return _String(value.stack || value);
    if (value === null || value === undefined || typeof value !== "object") return _String(value);
    const proto = _ObjectGetPrototypeOf(value);
    if (proto === _ObjectPrototype || proto === null || _ArrayIsArray(value)) {
      try {
        return _JsonStringify(value);
      } catch {
        return _String(value);
      }
    }
    return _String(value);
  }

  function formatAndEmitLog(prefix, args) {
    const mapped = _ReflectApply(_ArrayMap, args, [formatLogArg]);
    const joined = _String(_ReflectApply(_ArrayJoin, mapped, [" "]));
    emitLog(prefix ? prefix + joined : joined);
  }

  const safeConsole = _ObjectFreeze({
    log: (...args) => formatAndEmitLog("", args),
    info: (...args) => formatAndEmitLog("", args),
    debug: (...args) => formatAndEmitLog("", args),
    warn: (...args) => formatAndEmitLog("[warn] ", args),
    error: (...args) => formatAndEmitLog("[error] ", args),
  });

  function cloneValue(value, seen = new _WeakMap()) {
    if (value === null || typeof value !== "object") return value;
    if (_ReflectApply(_WeakMapHas, seen, [value])) return _ReflectApply(_WeakMapGet, seen, [value]);
    if (value instanceof _Date) return new _Date(_ReflectApply(_DateGetTime, value, []));
    if (value instanceof _RegExp) return new _RegExp(value.source, value.flags);
    if (value instanceof _ArrayBuffer) return _ReflectApply(_ArrayBufferSlice, value, [0]);
    if (_ArrayBufferIsView(value)) {
      const bytes = new _Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      const copy = new _Uint8Array(bytes.length);
      _ReflectApply(_Uint8ArraySet, copy, [bytes]);
      return new value.constructor(copy.buffer);
    }
    if (value instanceof _Map) {
      const out = new _Map();
      _ReflectApply(_WeakMapSet, seen, [value, out]);
      for (const [k, v] of _ReflectApply(_MapEntries, value, [])) {
        _ReflectApply(_MapSet, out, [cloneValue(k, seen), cloneValue(v, seen)]);
      }
      return out;
    }
    if (value instanceof _Set) {
      const out = new _Set();
      _ReflectApply(_WeakMapSet, seen, [value, out]);
      for (const item of _ReflectApply(_SetValues, value, [])) {
        _ReflectApply(_SetAdd, out, [cloneValue(item, seen)]);
      }
      return out;
    }
    if (_ArrayIsArray(value)) {
      const out = new _Array(value.length);
      _ReflectApply(_WeakMapSet, seen, [value, out]);
      for (let i = 0; i < value.length; i++) {
        if (_ObjectHasOwn(value, i)) out[i] = cloneValue(value[i], seen);
      }
      return out;
    }
    const out = {};
    _ReflectApply(_WeakMapSet, seen, [value, out]);
    for (const [key, nested] of _ObjectEntries(value)) {
      out[key] = cloneValue(nested, seen);
    }
    return out;
  }

  class SandboxURLSearchParams {
    #entries = [];

    constructor(init) {
      if (init === undefined) return;
      if (typeof init === "string") {
        const clean = _ReflectApply(_StringStartsWith, init, ["?"])
          ? _ReflectApply(_StringSlice, init, [1])
          : init;
        if (!clean) return;
        for (const pair of _ReflectApply(_StringSplit, clean, ["&"])) {
          if (!pair) continue;
          const eqIdx = _ReflectApply(_StringIndexOf, pair, ["="]);
          const rawKey = eqIdx === -1 ? pair : _ReflectApply(_StringSlice, pair, [0, eqIdx]);
          const rawVal = eqIdx === -1 ? "" : _ReflectApply(_StringSlice, pair, [eqIdx + 1]);
          _ReflectApply(_ArrayPush, this.#entries, [
            [
              _decodeURIComponent(_ReflectApply(_StringReplace, rawKey, [/\+/g, " "])),
              _decodeURIComponent(_ReflectApply(_StringReplace, rawVal, [/\+/g, " "])),
            ],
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
          _ReflectApply(_ArrayPush, this.#entries, [[_String(pair[0]), _String(pair[1])]]);
        }
        return;
      }
      if (typeof init === "object" && init !== null) {
        for (const [k, v] of _ObjectEntries(init)) {
          _ReflectApply(_ArrayPush, this.#entries, [[_String(k), _String(v)]]);
        }
      }
    }

    append(name, value) {
      _ReflectApply(_ArrayPush, this.#entries, [[_String(name), _String(value)]]);
    }

    delete(name) {
      const key = _String(name);
      this.#entries = _ReflectApply(_ArrayFilter, this.#entries, [([k]) => k !== key]);
    }

    get(name) {
      const key = _String(name);
      const found = _ReflectApply(_ArrayFind, this.#entries, [([k]) => k === key]);
      return found ? found[1] : null;
    }

    getAll(name) {
      const key = _String(name);
      const filtered = _ReflectApply(_ArrayFilter, this.#entries, [([k]) => k === key]);
      return _ReflectApply(_ArrayMap, filtered, [([, v]) => v]);
    }

    has(name) {
      const key = _String(name);
      return _ReflectApply(_ArraySome, this.#entries, [([k]) => k === key]);
    }

    set(name, value) {
      const key = _String(name);
      const val = _String(value);
      let replaced = false;
      const next = [];
      for (const [k, v] of this.#entries) {
        if (k !== key) {
          _ReflectApply(_ArrayPush, next, [[k, v]]);
          continue;
        }
        if (!replaced) {
          _ReflectApply(_ArrayPush, next, [[key, val]]);
          replaced = true;
        }
      }
      if (!replaced) _ReflectApply(_ArrayPush, next, [[key, val]]);
      this.#entries = next;
    }

    sort() {
      _ReflectApply(_ArraySort, this.#entries, [
        (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
      ]);
    }

    entries() {
      return _ReflectApply(_ArrayMap, this.#entries, [([k, v]) => [k, v]])[Symbol.iterator]();
    }

    keys() {
      return _ReflectApply(_ArrayMap, this.#entries, [([k]) => k])[Symbol.iterator]();
    }

    values() {
      return _ReflectApply(_ArrayMap, this.#entries, [([, v]) => v])[Symbol.iterator]();
    }

    forEach(cb, thisArg) {
      for (const [k, v] of this.#entries) _ReflectApply(cb, thisArg, [v, k, this]);
    }

    [Symbol.iterator]() {
      return this.entries();
    }

    toString() {
      const encode = (s) =>
        _ReflectApply(
          _StringReplace,
          _ReflectApply(_StringReplace, _encodeURIComponent(s), [/%20/g, "+"]),
          [/[!'()*~]/g, (c) => "%" + _ReflectApply(_StringCharCodeAt, c, [0]).toString(16).toUpperCase()],
        );
      const parts = _ReflectApply(_ArrayMap, this.#entries, [([k, v]) => encode(k) + "=" + encode(v)]);
      return _ReflectApply(_ArrayJoin, parts, ["&"]);
    }
  }

  function safeSetTimeout(fn, delayMs, ...args) {
    if (typeof fn !== "function") throw new _TypeError("Callback must be a function");
    const id = nextTimerId++;
    const numericDelay = _Number(delayMs) || 0;
    _ReflectApply(_MapSet, pendingTimers, [id, () => _ReflectApply(fn, undefined, args)]);
    scheduleHostTimer(id, numericDelay);
    return id;
  }

  function safeClearTimeout(id) {
    const numId = _Number(id);
    if (!_ReflectApply(_MapHas, pendingTimers, [numId])) return;
    _ReflectApply(_MapDelete, pendingTimers, [numId]);
    cancelHostTimer(numId);
  }

  _ObjectDefineProperties(globalThis, {
    console: { value: safeConsole, writable: false, configurable: false, enumerable: true },
    structuredClone: { value: (v) => cloneValue(v), writable: false, configurable: false, enumerable: true },
    URLSearchParams: { value: SandboxURLSearchParams, writable: false, configurable: false, enumerable: true },
    btoa: { value: (s) => sandboxBtoa(s), writable: false, configurable: false, enumerable: true },
    atob: { value: (s) => sandboxAtob(s), writable: false, configurable: false, enumerable: true },
    setTimeout: { value: safeSetTimeout, writable: false, configurable: false, enumerable: true },
    clearTimeout: { value: safeClearTimeout, writable: false, configurable: false, enumerable: true },
  });

  function resolveRpc(id, ok, hasValue, valueJson, error) {
    const entry = _ReflectApply(_MapGet, pendingRpc, [id]);
    if (!entry) return;
    _ReflectApply(_MapDelete, pendingRpc, [id]);
    if (!ok) {
      entry.reject(new _Error(_String(error || "RPC error")));
      return;
    }
    try {
      entry.resolve(hasValue ? parseCodemode(valueJson) : undefined);
    } catch (err) {
      entry.reject(err);
    }
  }

  function fireTimer(id) {
    const cb = _ReflectApply(_MapGet, pendingTimers, [id]);
    if (!cb) return;
    _ReflectApply(_MapDelete, pendingTimers, [id]);
    cb();
  }

  function rpcInvoke(providerName, toolName, args) {
    const id = nextRpcId++;
    return new _Promise((resolve, reject) => {
      _ReflectApply(_MapSet, pendingRpc, [id, { resolve, reject }]);
      let argsJson = "[]";
      try {
        argsJson = stringifyCodemode(args) ?? "[]";
      } catch (err) {
        _ReflectApply(_MapDelete, pendingRpc, [id]);
        reject(err);
        return;
      }
      startRpc(id, _String(providerName), _String(toolName), _String(argsJson));
    });
  }

  function attachProvider(name, knownToolsJson) {
    const knownTools = new _Set(_JsonParse(knownToolsJson));
    const proxy = new _Proxy(
      {},
      {
        get: (target, prop) => {
          if (_ObjectHasOwn(target, prop)) return target[prop];
          if (typeof prop !== "string") return undefined;
          if (prop === "then" && !_ReflectApply(_SetHas, knownTools, ["then"])) return undefined;
          return (...args) => rpcInvoke(name, prop, args);
        },
      },
    );
    _ObjectDefineProperty(globalThis, name, {
      value: proxy,
      writable: false,
      configurable: false,
      enumerable: true,
    });
  }

  function startRun(code, preludesJson) {
    try {
      const preludes = _JsonParse(preludesJson);
      for (const prelude of preludes) {
        const preludeFn = new _Function(prelude);
        preludeFn();
      }
      const entryFn = new _Function("return (\n" + code + "\n)")();
      const settled = _ReflectApply(_PromiseResolve, _Promise, [entryFn()]);
      _ReflectApply(_PromiseThen, settled, [
        (value) => {
          try {
            if (value === undefined) {
              finishExecution(true, false, "", "");
              return;
            }
            const serialized = stringifyCodemode(value);
            if (serialized === undefined) {
              finishExecution(true, false, "", "");
              return;
            }
            finishExecution(true, true, _String(serialized), "");
          } catch (err) {
            finishExecution(false, false, "", safeErrorMessage(err));
          }
        },
        (err) => {
          finishExecution(false, false, "", safeErrorMessage(err));
        },
      ]);
    } catch (err) {
      finishExecution(false, false, "", safeErrorMessage(err));
    }
  }

  return { resolveRpc, fireTimer, attachProvider, startRun };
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

function createVmSession(
  onFinish: (outcome: {
    ok: boolean;
    hasResult: boolean;
    resultJson: string;
    error: string;
  }) => void,
): {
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
    finishExecution: (ok: boolean, hasResult: boolean, resultJson: string, error: string) => void,
  ) => VmBridge;

  let bridge!: VmBridge;
  bridge = bootstrap(
    (line: unknown) => {
      try {
        if (typeof line === "string") {
          logs.push(line);
        }
      } catch {
        // Never allow a host exception to surface inside the VM compartment.
      }
    },
    (id: unknown, provider: unknown, tool: unknown, argsJson: unknown) => {
      try {
        if (
          typeof id !== "number" ||
          typeof provider !== "string" ||
          typeof tool !== "string" ||
          typeof argsJson !== "string"
        ) {
          return;
        }
        sendToParent({
          type: "rpc-call",
          id,
          provider,
          tool,
          argsJson,
        });
      } catch {
        // Swallow host-side send failures to avoid crossing realms.
      }
    },
    (id: unknown, delayMs: unknown) => {
      try {
        if (typeof id !== "number" || typeof delayMs !== "number" || !Number.isFinite(delayMs)) {
          return;
        }
        const clampedDelay = Math.max(0, Math.min(delayMs, 2_147_483_647));
        const handle = setTimeout(() => {
          activeTimers.delete(id);
          bridge.fireTimer(id);
        }, clampedDelay);
        activeTimers.set(id, handle);
      } catch {
        // Swallow host timer errors to avoid crossing realms.
      }
    },
    (id: unknown) => {
      try {
        if (typeof id !== "number") return;
        const handle = activeTimers.get(id);
        if (handle === undefined) return;
        clearTimeout(handle);
        activeTimers.delete(id);
      } catch {
        // Swallow host timer errors to avoid crossing realms.
      }
    },
    (ok: unknown, hasResult: unknown, resultJson: unknown, error: unknown) => {
      try {
        onFinish({
          ok: ok === true,
          hasResult: hasResult === true,
          resultJson: typeof resultJson === "string" ? resultJson : "",
          error: typeof error === "string" ? error : "",
        });
      } catch {
        // Swallow host completion errors to avoid crossing realms.
      }
    },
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
    let settled = false;

    let session!: ReturnType<typeof createVmSession>;
    session = createVmSession((outcome) => {
      if (settled) return;
      settled = true;
      if (!outcome.ok) {
        finishWithResult({
          type: "result",
          error: outcome.error || "Sandbox execution failed",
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
    });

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

      session.bridge.startRun(code, JSON.stringify(preludes));
    } catch (err: unknown) {
      if (settled) return;
      settled = true;
      finishWithResult({
        type: "result",
        error: err instanceof Error ? err.message : String(err),
        logs: session.logs,
      });
    }
  });
}

startRunner();
