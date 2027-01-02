# Project Rules

## Package Manager and Workspace

1. Use `pnpm` v12 (`Node.js` `>=22.0.0`).
2. Never use `npm` or `yarn` in this repository.
3. Put all `pnpm` settings and `catalog:` pins in `pnpm-workspace.yaml` using camelCase keys.
4. Never put `pnpm` settings in `package.json`.
5. Put only authentication tokens in `.npmrc`, and never commit `.npmrc`.

## Build and Code Standards

1. Write strict TypeScript ESM (`NodeNext` module resolution).
2. Configure Vite 8 with `build.rolldownOptions`, and never use `build.rollupOptions`.
3. Never edit files inside `dist/`, `coverage/`, or `.wrangler/`.
4. Keep runtime `dependencies` free of native build scripts so `npx` and `pnx` run without prompts.
5. Keep each function small and focused on one responsibility.
6. Design unit tests with the `unit-test-design` skill across boundaries, `MC/DC` branches, syntax mutations, properties, and mutant killing.

## Environment Files and Secrets

1. Commit `.env.example` as the configuration template.
2. Never stage or commit `.env`, `.env.*`, or `.dev.vars`.
3. Reject staged secret files in `.husky/pre-commit`.

## MCP Transport and Security

1. Never write logs or banners to `stdout` during MCP `stdio` transport.
2. Write all server logs and errors to `stderr`.
3. Lock outbound Jira HTTP requests to the configured origin.
4. Keep `JIRA_READ_ONLY=true` protective against writes while allowing safe read-only JQL `POST` endpoints.
5. Run untrusted generated code inside an isolated sandbox with zero environment secrets.

## OpenAPI Specs, Proxy Headers, and Progressive Disclosure

1. Audit all `deprecated: true` operations and non-JSON request bodies whenever bundled OpenAPI specs change.
2. Block removed Jira endpoints before network I/O and strip them from `codemode.spec()`.
3. Inject required non-auth headers such as `X-ExperimentalApi` and `X-Atlassian-Token` inside the host requester.
4. Keep `JIRA_CODEMODE_INSTRUCTIONS` below `1650` characters and serialized `tools/list` output below `6500` bytes.
5. Put fatal `400`, `403`, `410`, and overwrite traps plus companion-skill cues in `src/server/instructions.ts`.
6. Put multi-step workflow playbooks and rich-text schemas in companion skills under `jatkeshave/skills`.

## Checks and Rule Linting

1. Run `pnpm run lint`, `pnpm run typecheck`, `pnpm test`, and `pnpm run test:coverage` before each commit.
2. Write commit messages in Conventional Commits format.
3. Check every new or updated rule and skill file with `ste-lint.py` before you commit.
