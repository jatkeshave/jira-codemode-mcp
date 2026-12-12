import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "../src/index.js";

describe("package root", () => {
  it("exports the expected package name", () => {
    expect(PACKAGE_NAME).toBe("jira-codemode-mcp");
  });
});
