import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CLI_BIN_NAME, PACKAGE_NAME } from "../src/index.js";

describe("package root", () => {
  it("exports the expected package and CLI binary names", () => {
    expect(PACKAGE_NAME).toBe("@jatkeshave/jira-codemode-mcp");
    expect(CLI_BIN_NAME).toBe("jira-codemode-mcp");
  });

  it("matches package.json and server.json identifiers and bin key", () => {
    const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf8")) as {
      name: string;
      bin: Record<string, string>;
    };
    const server = JSON.parse(readFileSync(resolve("server.json"), "utf8")) as {
      packages: Array<{ identifier: string }>;
    };

    expect(pkg.name).toBe(PACKAGE_NAME);
    expect(server.packages[0]?.identifier).toBe(PACKAGE_NAME);
    expect(Object.hasOwn(pkg.bin, CLI_BIN_NAME)).toBe(true);
  });
});
