import { chmodSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    {
      name: "chmod-adf-cli",
      closeBundle() {
        const cliPath = resolve(
          import.meta.dirname,
          "skills/jira-codemode-adf/scripts/adf-cli.mjs",
        );
        if (existsSync(cliPath)) {
          chmodSync(cliPath, 0o755);
        }
      },
    },
  ],
  build: {
    target: "node22",
    outDir: "skills/jira-codemode-adf/scripts",
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: {
        "adf-cli": resolve(import.meta.dirname, "scripts/adf/adf-cli.ts"),
      },
      formats: ["es"],
      fileName: () => "adf-cli.mjs",
    },
    rolldownOptions: {
      external: [/^node:/],
      output: {
        banner: "#!/usr/bin/env node",
      },
    },
  },
});
