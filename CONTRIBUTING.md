# Contributing to `jira-codemode-mcp`

Thank you for contributing to `jira-codemode-mcp`! Please review [AGENTS.md](./AGENTS.md) and these guidelines before opening a pull request.

## Prerequisites

- **Node.js** `>=22.0.0` (required for the Node.js `--permission` sandbox model and native `.env` loading via `process.loadEnvFile`)
- **pnpm** `v12` (never use `npm` or `yarn` in this repository)

## Local Development Setup

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/jatkeshave/jira-codemode-mcp.git
   cd jira-codemode-mcp
   pnpm install
   ```

2. Create a local, untracked environment file from the committed template:

   ```bash
   cp .env.example .env
   ```

   Edit `.env` with your Jira Cloud credentials (`JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, or OAuth 2.0 / PAT credentials).
   `.env`, `.env.*` (other than `.env.example`), `.dev.vars`, and `.npmrc` are gitignored and rejected by `.husky/pre-commit` so secrets are never staged or committed.

3. Verify your Jira connection and inspect generated client configurations:

   ```bash
   pnpm run doctor
   ```

## Common Commands

| Command                  | Purpose                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `pnpm run dev`           | Run the CLI from TypeScript source via `tsx`                                          |
| `pnpm run doctor`        | Test live `/rest/api/3/myself` connectivity and print client configs                  |
| `pnpm run lint`          | Run Biome formatter and linter checks                                                 |
| `pnpm run lint:fix`      | Auto-format and fix lint issues with Biome                                            |
| `pnpm run typecheck`     | Run strict TypeScript typechecking (`tsc --noEmit`)                                   |
| `pnpm test`              | Run the Vitest unit and MCP protocol integration suite                                |
| `pnpm run build`         | Bundle `dist/` with Vite 8 (Rolldown + `vite-plugin-dts`)                             |
| `pnpm run test:pack`     | Pack tarball, assert `.env` exclusion, and smoke-test `npx` & `pnx`                   |
| `pnpm run validate:mcp`  | Validate `server.json` with the Official MCP Registry `mcp-publisher`                 |
| `pnpm run check:secrets` | Fail if `.env`, `.env.*`, `.dev.vars`, or `.npmrc` files are tracked in Git           |
| `pnpm run check:ste100`  | Check `AGENTS.md` and `skills/**/*.md` against Strict ASD-STE100 rules                |
| `pnpm run sync:spec`     | Refresh and compact official Atlassian OAS3 specs into `specs/`                       |
| `pnpm run build:skill`   | Bundle standalone `jira-codemode-adf` CLI via Vite 8 (`vite.skill.config.ts`)         |
| `pnpm run sync:adf`      | Sync `@atlaskit/adf-schema` v1 `full` schema (`-- --force` supported) & rebuild skill |

## Project Standards

- **Strict TypeScript ESM**: Use `NodeNext` module resolution, `verbatimModuleSyntax`, and small, single-responsibility functions.
- **Vite 8 & pnpm v12**: Put all `pnpm` settings and `catalog:` pins in `pnpm-workspace.yaml` with camelCase keys (never in `package.json`), and configure Vite 8 with `build.rolldownOptions` (never `build.rollupOptions`).
- **Zero Native Runtime Build Scripts**: Keep runtime `dependencies` pure JS/TS so `npx -y @jatkeshave/jira-codemode-mcp` and `pnx @jatkeshave/jira-codemode-mcp` run with zero interactive prompts.
- **Companion Skills (`skills/`)**: Register workspace skills in `.agents/skills.json` (`{"entries":[{"path":"skills"}]}`). Bundle standalone skill CLIs (such as `skills/jira-codemode-adf/scripts/adf-cli.mjs`) with Vite 8 `build.rolldownOptions` and zero external runtime dependencies so they run with `node` from any directory.
- **MCP `stdio` Purity**: Never write logs or banners to `stdout` when running MCP `stdio` transport; write all server diagnostics to `stderr`.
- **Rule & Skill Linting**: When creating or updating `AGENTS.md`, rule files, or `skills/**/*.md`, keep them compliant with Strict ASD-STE100 and check them with `ste-lint.py`. CI also runs automated ASD-STE100 checks across `AGENTS.md` and `skills/**/*.md`.

## Commit & Pull Request Guidelines

- Follow **Conventional Commits** (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `ci:`). Husky (`commit-msg` via `commitlint`) enforces commit message formatting automatically.
- Before opening a PR, verify the full local quality gate passes (and run `pnpm run build:skill` if you modified `scripts/adf/` or `vite.skill.config.ts`):

  ```bash
  pnpm run lint && pnpm run typecheck && pnpm test && pnpm run build && pnpm run test:pack && pnpm run validate:mcp
  ```

- If you modify pages in `wiki/`, the `sync-wiki` workflow automatically mirrors `wiki/*.md` to the GitHub Wiki upon merge to `main`.
- Weekly schema syncs run via `.github/workflows/sync-jira-spec.yml` (Atlassian OAS3 specs) and `.github/workflows/sync-adf-schema.yml` (`@atlaskit/adf-schema` `full`, content-hash gated).

## CI/CD & Local Workflow Verification

See [`docs/CI_CD.md`](./docs/CI_CD.md) for workflow diagrams, the permissions and OIDC matrix, Dependabot schedules, and release runbooks.

Run the standalone CI hygiene checks locally before opening a PR:

```bash
pnpm run check:secrets
pnpm run check:ste100
```

Test Linux workflow jobs locally with Docker and [`act`](https://github.com/nektos/act) (configured via `.actrc`):

```bash
act --list
act -n -W .github/workflows/ci.yml
act -W .github/workflows/ci.yml -j hygiene
act -W .github/workflows/ci.yml -j quality
act -W .github/workflows/security.yml -j supply-chain
```
