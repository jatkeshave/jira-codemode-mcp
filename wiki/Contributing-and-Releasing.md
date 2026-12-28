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

- **`.husky/pre-commit`**: Blocks staged `.env`, `.env.*` (except `.env.example`), `.dev.vars`, and `.npmrc`, then runs `lint-staged` (Biome) and `pnpm run typecheck`.
- **`.husky/commit-msg`**: Enforces Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `refactor:`, `test:`) via `commitlint`.
- **`.husky/pre-push`**: Runs `pnpm test`.

## Automated CI/CD Workflows

Six SHA-pinned GitHub Actions workflows automate verification, security scans, releases, schema syncs, and wiki mirroring. See [docs/CI_CD.md](https://github.com/jatkeshave/jira-codemode-mcp/blob/main/docs/CI_CD.md) for Mermaid diagrams, the least-privilege permissions matrix, local `act` testing, and operational runbooks.

| Workflow              | Triggers & Schedules                                                             | Purpose                                                                                                                                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ci.yml`              | Push / PR to `main`, Monday 05:00 UTC, `workflow_dispatch`                       | `changes`, `hygiene` (secrets, ASD-STE100, `actionlint`, `zizmor`), `quality` (includes `build:skill` diff & `wrangler deploy --dry-run`), `docker-build` (`--version` smoke & Trivy), `packed-cli-smoke` (Node 24), `ci-gate` |
| `security.yml`        | Push / PR to `main`, Monday 04:00 UTC, `workflow_dispatch`                       | `changes`, `codeql`, `supply-chain` (`pnpm audit --audit-level=high`, secrets), PR `dependency-review` (`contents: read`), `workflow-audit` (`zizmor`), `security-gate`                                                        |
| `release.yml`         | Push to `main`, `workflow_dispatch` (`tag: vX.Y.Z`)                              | 3-stage pipeline: `release-please` (`jira-codemode-ci-bot` App token, `v5.0.4`) -> Linux (Node 22 & 24) `release-smoke` (no cache) -> `publish` (`environment: release`, npm + MCP Registry `v1.8.43` OIDC, 6×15s retries)     |
| `sync-jira-spec.yml`  | Monday 06:00 UTC, `workflow_dispatch`                                            | Runs `pnpm run sync:spec`, validates `lint`/`typecheck`/`test`/`build`, and opens a PR with the App token (triggering `ci-gate` and `security-gate`)                                                                           |
| `sync-adf-schema.yml` | Monday 07:00 UTC, `workflow_dispatch`                                            | Runs content-hash-gated `pnpm run sync:adf`, validates `lint`/`typecheck`/`test`/`build`, and opens a PR with the App token                                                                                                    |
| `sync-wiki.yml`       | Push to `main` touching `wiki/**` or `scripts/push-wiki.ts`, `workflow_dispatch` | Mirrors `wiki/*.md` via `node scripts/push-wiki.ts` on Node 24 (zero `pnpm install`, `GIT_CONFIG_*` `http.extraheader` auth)                                                                                                   |

## Pushing the GitHub Wiki Manually

Before `sync-wiki.yml` or `node scripts/push-wiki.ts` can push for the first time, initialize the Wiki once via the GitHub UI (**Wiki** tab -> **Create the first page**). Preview changes locally with:

```bash
node scripts/push-wiki.ts --dry-run
```
