# Contributing and Releasing

## Local Development Setup

```bash
git clone https://github.com/jatkeshave/jira-codemode-mcp.git
cd jira-codemode-mcp
pnpm install
cp .env.example .env
```

Never use `npm` or `yarn` in this repository. All workspace settings and dependency pins live in `pnpm-workspace.yaml` (`catalog:`), and Vite 8 uses `build.rolldownOptions` in `vite.config.ts`.

## Quality Gate

Run the full quality gate locally before opening a PR:

```bash
pnpm run lint          # Biome lint + format check
pnpm run typecheck     # Strict TypeScript check
pnpm test              # Vitest unit + MCP integration suite
pnpm run build         # Vite 8 multi-entry build + .d.ts + specs copy
pnpm run build:skill   # Vite 8 Rolldown build for skills/jira-codemode-adf/scripts/adf-cli.mjs
pnpm run sync:adf      # Sync @atlaskit/adf-schema v1 full schema (-- --force) & rebuild skill
pnpm run test:pack     # Tarball check (no .env) + npx/pnx smoke test
pnpm run validate:mcp  # Official MCP Registry server.json validation
```

Workspace companion skills live under `skills/` (discovered via `.agents/skills.json`). When editing `AGENTS.md`, rule files, or `skills/**/*.md`, keep all prose compliant with Strict ASD-STE100 and check every file with `ste-lint.py` (enforced by `ci.yml` on `AGENTS.md` and `skills/**/*.md`).

## Git Hooks & Conventional Commits

Husky v9 enforces:

- **`.husky/pre-commit`**: Blocks staged `.env` / `.env.*` (except `.env.example`) / `.dev.vars`, then runs `lint-staged` (Biome) and `pnpm run typecheck`.
- **`.husky/commit-msg`**: Enforces Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `refactor:`, `test:`) via `commitlint`.
- **`.husky/pre-push`**: Runs `pnpm test`.

## Automated CI/CD Workflows

Six GitHub Actions workflows keep releases, specs, ADF schemas, wiki pages, and security automated:

| Workflow              | Trigger                                        | Purpose                                                                                                                                                                                                                    |
| --------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`              | Push / PR to `main`                            | Checks `AGENTS.md` and `skills/**/*.md` (Strict ASD-STE100), runs full quality gate, and runs `test:pack` across Ubuntu, macOS, and Windows                                                                                |
| `release.yml`         | Push to `main`                                 | Runs Release Please (`package.json` + `server.json`), publishes to npm via OIDC `--provenance`, and publishes `server.json` to the Official MCP Registry via `github-oidc` with bounded retry (up to 6 attempts, 15s wait) |
| `sync-wiki.yml`       | Changes to `wiki/**` or `scripts/push-wiki.ts` | Mirrors `wiki/*.md` to `jatkeshave/jira-codemode-mcp.wiki.git` via `pnpm run wiki:push`                                                                                                                                    |
| `sync-jira-spec.yml`  | Weekly (Monday 06:00 UTC) & manual dispatch    | Runs `pnpm run sync:spec`, validates tests/build, and opens a PR if Atlassian OAS3 specs changed                                                                                                                           |
| `sync-adf-schema.yml` | Weekly (Monday 07:00 UTC) & manual dispatch    | Runs `pnpm run sync:adf` (content-hash gated so patch bumps without schema changes open zero PRs), runs lint/typecheck/test, and opens a PR if ADF v1 `full` schema changed                                                |
| `security.yml`        | Push / PR / Weekly                             | Runs CodeQL (`javascript-typescript`), `pnpm audit --audit-level=high`, and secret-tracking checks                                                                                                                         |

## Pushing the GitHub Wiki Manually

Before `sync-wiki.yml` or `pnpm run wiki:push` can push for the first time, initialize the Wiki once via the GitHub UI (**Wiki** tab -> **Create the first page**), then run:

```bash
pnpm run wiki:push
```
