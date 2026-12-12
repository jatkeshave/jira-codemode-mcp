import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildAuthHeaders, resolveJiraOrigin } from "../../src/jira/auth.js";
import { loadEnvIfPresent, parseJiraConfig } from "../../src/jira/config.js";

describe("loadEnvIfPresent", () => {
  const tempDirs: string[] = [];
  const originalEnvKeys = new Set(Object.keys(process.env));
  const trackedKeys = ["JIRA_TEST_EXISTING", "JIRA_TEST_FROM_FILE"];

  afterEach(() => {
    for (const key of trackedKeys) {
      if (!originalEnvKeys.has(key)) {
        delete process.env[key];
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("when .env file does not exist, returns false without throwing ENOENT", () => {
    const missingDir = mkdtempSync(join(tmpdir(), "jira-mcp-missing-env-"));
    tempDirs.push(missingDir);

    const loaded = loadEnvIfPresent(join(missingDir, ".env"));

    expect(loaded).toBe(false);
  });

  it("when default .env is absent in cwd, returns false without throwing ENOENT", () => {
    const emptyDir = mkdtempSync(join(tmpdir(), "jira-mcp-empty-cwd-"));
    tempDirs.push(emptyDir);
    const previousCwd = process.cwd();
    process.chdir(emptyDir);
    try {
      expect(loadEnvIfPresent()).toBe(false);
    } finally {
      process.chdir(previousCwd);
    }
  });

  it("when .env exists, populates unset vars without overwriting existing process.env vars", () => {
    const dir = mkdtempSync(join(tmpdir(), "jira-mcp-env-"));
    tempDirs.push(dir);
    const envPath = join(dir, ".env");
    writeFileSync(
      envPath,
      "JIRA_TEST_EXISTING=from_file\nJIRA_TEST_FROM_FILE=loaded_value\n",
      "utf8",
    );

    process.env.JIRA_TEST_EXISTING = "already_set";
    delete process.env.JIRA_TEST_FROM_FILE;

    const loaded = loadEnvIfPresent(envPath);

    expect(loaded).toBe(true);
    expect(process.env.JIRA_TEST_EXISTING).toBe("already_set");
    expect(process.env.JIRA_TEST_FROM_FILE).toBe("loaded_value");
  });
});

describe("parseJiraConfig and auth helpers", () => {
  it("when JIRA_BASE_URL, JIRA_EMAIL, and JIRA_API_TOKEN are set, parses basic auth and encodes Base64 Basic header", () => {
    const config = parseJiraConfig({
      JIRA_BASE_URL: "https://acme.atlassian.net/",
      JIRA_EMAIL: "bot@acme.com",
      JIRA_API_TOKEN: "secret-token",
      JIRA_CLOUD_ID: "",
      JIRA_ACCESS_TOKEN: "",
      JIRA_PAT: "",
    });

    expect(config).toEqual({
      auth: {
        mode: "basic",
        baseUrl: "https://acme.atlassian.net",
        email: "bot@acme.com",
        apiToken: "secret-token",
      },
      specs: ["platform", "agile", "jsm"],
      readOnly: false,
      timeoutMs: 30_000,
      maxRetries: 2,
      version: "0.1.0",
    });
    expect(resolveJiraOrigin(config.auth).origin).toBe("https://acme.atlassian.net");
    expect(buildAuthHeaders(config.auth)).toEqual({
      Authorization: `Basic ${Buffer.from("bot@acme.com:secret-token", "utf8").toString("base64")}`,
    });
  });

  it("when JIRA_CLOUD_ID and JIRA_ACCESS_TOKEN are set, resolves Atlassian OAuth origin with Bearer header", () => {
    const config = parseJiraConfig({
      JIRA_CLOUD_ID: "cloud-uuid-123",
      JIRA_ACCESS_TOKEN: "oauth-token-xyz",
    });

    expect(config.auth).toEqual({
      mode: "oauth",
      cloudId: "cloud-uuid-123",
      accessToken: "oauth-token-xyz",
    });
    expect(resolveJiraOrigin(config.auth).href).toBe(
      "https://api.atlassian.com/ex/jira/cloud-uuid-123",
    );
    expect(buildAuthHeaders(config.auth)).toEqual({
      Authorization: "Bearer oauth-token-xyz",
    });
  });

  it("when JIRA_BASE_URL and JIRA_PAT are set, parses PAT auth with Bearer header", () => {
    const config = parseJiraConfig({
      JIRA_BASE_URL: "https://jira.example.com",
      JIRA_PAT: "pat-secret",
    });

    expect(config.auth).toEqual({
      mode: "pat",
      baseUrl: "https://jira.example.com",
      pat: "pat-secret",
    });
    expect(buildAuthHeaders(config.auth)).toEqual({
      Authorization: "Bearer pat-secret",
    });
  });

  it("when JIRA_BASE_URL and JIRA_ACCESS_TOKEN are set without JIRA_CLOUD_ID, parses PAT auth", () => {
    const config = parseJiraConfig({
      JIRA_BASE_URL: "https://jira.example.com/subpath/",
      JIRA_ACCESS_TOKEN: "bearer-pat-token",
    });

    expect(config.auth).toEqual({
      mode: "pat",
      baseUrl: "https://jira.example.com/subpath",
      pat: "bearer-pat-token",
    });
    expect(resolveJiraOrigin(config.auth).href).toBe("https://jira.example.com/subpath");
  });

  it("allows http://localhost and http://127.0.0.1 for local testing", () => {
    const localhostConfig = parseJiraConfig({
      JIRA_BASE_URL: "http://localhost:8080",
      JIRA_PAT: "test-pat",
    });
    const loopbackConfig = parseJiraConfig({
      JIRA_BASE_URL: "http://127.0.0.1:9000",
      JIRA_PAT: "test-pat",
    });

    expect(resolveJiraOrigin(localhostConfig.auth).origin).toBe("http://localhost:8080");
    expect(resolveJiraOrigin(loopbackConfig.auth).origin).toBe("http://127.0.0.1:9000");
  });

  it("rejects http:// on non-localhost and URLs with credentials, query strings, or hashes", () => {
    expect(() =>
      parseJiraConfig({
        JIRA_BASE_URL: "http://acme.atlassian.net",
        JIRA_EMAIL: "a@b.com",
        JIRA_API_TOKEN: "tok",
      }),
    ).toThrow();

    expect(() =>
      parseJiraConfig({
        JIRA_BASE_URL: "https://user:pass@acme.atlassian.net",
        JIRA_EMAIL: "a@b.com",
        JIRA_API_TOKEN: "tok",
      }),
    ).toThrow();

    expect(() =>
      parseJiraConfig({
        JIRA_BASE_URL: "https://acme.atlassian.net?foo=bar",
        JIRA_EMAIL: "a@b.com",
        JIRA_API_TOKEN: "tok",
      }),
    ).toThrow();

    expect(() =>
      parseJiraConfig({
        JIRA_BASE_URL: "https://acme.atlassian.net#fragment",
        JIRA_EMAIL: "a@b.com",
        JIRA_API_TOKEN: "tok",
      }),
    ).toThrow();
  });

  it("rejects incomplete credentials and invalid cloud IDs", () => {
    expect(() => parseJiraConfig({})).toThrow();
    expect(() =>
      parseJiraConfig({
        JIRA_BASE_URL: "https://acme.atlassian.net",
        JIRA_EMAIL: "bot@acme.com",
      }),
    ).toThrow();
    expect(() =>
      parseJiraConfig({
        JIRA_CLOUD_ID: "../evil",
        JIRA_ACCESS_TOKEN: "tok",
      }),
    ).toThrow();
    expect(() =>
      parseJiraConfig({
        JIRA_BASE_URL: "https://acme.atlassian.net",
        JIRA_EMAIL: "bot@acme.com",
        JIRA_API_TOKEN: "bad\ntoken",
      }),
    ).toThrow();
    expect(() =>
      parseJiraConfig({
        JIRA_BASE_URL: "http://localhost.evil.com",
        JIRA_PAT: "pat",
      }),
    ).toThrow();
    expect(() =>
      parseJiraConfig({
        JIRA_BASE_URL: "ftp://acme.atlassian.net",
        JIRA_PAT: "pat",
      }),
    ).toThrow();
    expect(() =>
      resolveJiraOrigin({ mode: "oauth", cloudId: "../bad", accessToken: "tok" }),
    ).toThrow();
  });

  it("treats empty optional env placeholders as defaults and supports 1/0 boolean values", () => {
    const config = parseJiraConfig({
      JIRA_BASE_URL: "https://acme.atlassian.net",
      JIRA_PAT: "pat",
      JIRA_SPECS: "",
      JIRA_READ_ONLY: "",
      JIRA_TIMEOUT_MS: "",
      JIRA_MAX_RETRIES: "",
    });

    expect(config.specs).toEqual(["platform", "agile", "jsm"]);
    expect(config.readOnly).toBe(false);
    expect(config.timeoutMs).toBe(30_000);
    expect(config.maxRetries).toBe(2);

    const truthyNumeric = parseJiraConfig({
      JIRA_BASE_URL: "https://acme.atlassian.net",
      JIRA_PAT: "pat",
      JIRA_READ_ONLY: "1",
    });
    const falsyNumeric = parseJiraConfig({
      JIRA_BASE_URL: "https://acme.atlassian.net",
      JIRA_PAT: "pat",
      JIRA_READ_ONLY: "0",
    });
    expect(truthyNumeric.readOnly).toBe(true);
    expect(falsyNumeric.readOnly).toBe(false);
  });

  it("parses JIRA_SPECS, JIRA_READ_ONLY, JIRA_TIMEOUT_MS, JIRA_MAX_RETRIES, and applies overrides", () => {
    const config = parseJiraConfig(
      {
        JIRA_BASE_URL: "https://acme.atlassian.net",
        JIRA_PAT: "pat",
        JIRA_SPECS: "platform, agile",
        JIRA_READ_ONLY: "true",
        JIRA_TIMEOUT_MS: "15000",
        JIRA_MAX_RETRIES: "4",
      },
      {
        specs: ["jsm"],
        readOnly: false,
        version: "1.2.3",
      },
    );

    expect(config.specs).toEqual(["jsm"]);
    expect(config.readOnly).toBe(false);
    expect(config.timeoutMs).toBe(15_000);
    expect(config.maxRetries).toBe(4);
    expect(config.version).toBe("1.2.3");

    const envOnly = parseJiraConfig({
      JIRA_BASE_URL: "https://acme.atlassian.net",
      JIRA_PAT: "pat",
      JIRA_SPECS: "platform,jsm",
      JIRA_READ_ONLY: "true",
      JIRA_TIMEOUT_MS: "5000",
      JIRA_MAX_RETRIES: "0",
    });

    expect(envOnly.specs).toEqual(["platform", "jsm"]);
    expect(envOnly.readOnly).toBe(true);
    expect(envOnly.timeoutMs).toBe(5_000);
    expect(envOnly.maxRetries).toBe(0);
  });

  it("rejects invalid server option values", () => {
    const baseEnv = {
      JIRA_BASE_URL: "https://acme.atlassian.net",
      JIRA_PAT: "pat",
    };

    expect(() => parseJiraConfig({ ...baseEnv, JIRA_SPECS: "platform,unknown" })).toThrow();
    expect(() => parseJiraConfig({ ...baseEnv, JIRA_READ_ONLY: "maybe" })).toThrow();
    expect(() => parseJiraConfig({ ...baseEnv, JIRA_TIMEOUT_MS: "0" })).toThrow();
    expect(() => parseJiraConfig({ ...baseEnv, JIRA_MAX_RETRIES: "-1" })).toThrow();
  });
});
