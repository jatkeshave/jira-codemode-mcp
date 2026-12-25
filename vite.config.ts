import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";

const entries: Record<string, string> = {
  index: resolve(import.meta.dirname, "src/index.ts"),
};

const cliEntry = resolve(import.meta.dirname, "src/cli.ts");
if (existsSync(cliEntry)) {
  entries.cli = cliEntry;
}

const sandboxRunnerEntry = resolve(import.meta.dirname, "src/executors/sandbox-runner.ts");
if (existsSync(sandboxRunnerEntry)) {
  entries["sandbox-runner"] = sandboxRunnerEntry;
}

export default defineConfig({
  plugins: [
    dts({
      include: [
        "src/index.ts",
        "src/identity.ts",
        "src/jira/**",
        "src/server/**",
        "src/spec/**",
        "src/executors/node-sandbox-executor.ts",
        "src/doctor/**",
      ],
    }),
    {
      name: "copy-specs-and-chmod-cli",
      closeBundle() {
        const specsSrc = resolve(import.meta.dirname, "specs");
        const specsOut = resolve(import.meta.dirname, "dist/specs");
        if (existsSync(specsSrc)) {
          mkdirSync(specsOut, { recursive: true });
          for (const file of readdirSync(specsSrc)) {
            if (file.endsWith(".json")) {
              copyFileSync(resolve(specsSrc, file), resolve(specsOut, file));
            }
          }
        }
        const cliOut = resolve(import.meta.dirname, "dist/cli.js");
        if (existsSync(cliOut)) {
          chmodSync(cliOut, 0o755);
        }
      },
    },
  ],
  build: {
    target: "node22",
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: entries,
      formats: ["es"],
    },
    rolldownOptions: {
      external: [
        /^node:/,
        "@cloudflare/codemode",
        "@cloudflare/codemode/mcp",
        /^@modelcontextprotocol\/sdk/,
        "zod",
      ],
    },
  },
});
