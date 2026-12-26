# CI/CD Architecture and Operations

[![CI](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/ci.yml)
[![Security](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/security.yml/badge.svg)](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/security.yml)
[![Release](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/release.yml/badge.svg)](https://github.com/jatkeshave/jira-codemode-mcp/actions/workflows/release.yml)

This guide describes the six GitHub Actions workflows, security controls, local `act` testing commands, and operational runbooks for `@jatkeshave/jira-codemode-mcp`. View live runs in the [GitHub Actions tab](https://github.com/jatkeshave/jira-codemode-mcp/actions).

## Design Principles

- **Dedicated bot identity**: Automated PRs (`release.yml`, `sync-jira-spec.yml`, `sync-adf-schema.yml`) mint short-lived tokens from the `jira-codemode-ci-bot` GitHub App via `actions/create-github-app-token`. Bot-created PRs run both `ci-gate` and `security-gate`, while repository `GITHUB_TOKEN` defaults remain read-only with PR approval disabled.
- **Keyless OIDC publishing**: Production publishing uses GitHub OpenID Connect (`id-token: write`) bound to the `release` environment for both npm (`--provenance`) and the Official MCP Registry (`github-oidc`). The repository stores no long-lived npm or registry publish tokens.
- **Immutable action pins**: Every `uses:` reference in `.github/workflows/` and `.github/actions/` pins a 40-character commit SHA for a `node24`, composite, or container action. `zizmor` and GitHub's `sha_pinning_required` setting enforce this rule.
- **Least-privilege jobs**: Every workflow sets top-level `permissions: {}`. Individual jobs declare only the scopes they need, pass `persist-credentials: false` to `actions/checkout`, and define explicit `timeout-minutes`.

---

## Pipeline Diagrams

### PR and Push Verification

Local Husky hooks catch secret files, formatting, type errors, commit message errors, and test failures before code leaves a workstation. GitHub Actions runs `ci.yml` and `security.yml` in parallel and reports two required status checks (`ci-gate` and `security-gate`).

```mermaid
flowchart TD
    DEV["Developer commit and push"] --> HUSKY["Husky hooks (pre-commit, commit-msg, pre-push)"]
    HUSKY --> GH["GitHub PR or push to main"]

    GH --> CIC["ci.yml: changes"]
    CIC --> HYG["hygiene (secrets, STE100, actionlint, zizmor)"]
    CIC --> QUAL["quality (lint, typecheck, coverage, build, skill, pack, mcp, wrangler dry-run)"]
    CIC --> DOCK["docker-build (build, smoke, Trivy scan)"]
    QUAL --> XPLAT["cross-platform-smoke (ubuntu/24 on PR; 3-OS on main/schedule/dispatch)"]
    HYG --> CIGATE["ci-gate (required check)"]
    QUAL --> CIGATE
    DOCK --> CIGATE
    XPLAT --> CIGATE

    GH --> SECC["security.yml: changes"]
    SECC --> CQL["codeql (JS/TS when code changes)"]
    GH --> SC["supply-chain (pnpm audit, secrets check)"]
    GH --> DEPR["dependency-review (PRs only)"]
    GH --> WAUD["workflow-audit (zizmor)"]
    CQL --> SECGATE["security-gate (required check)"]
    SC --> SECGATE
    DEPR --> SECGATE
    WAUD --> SECGATE
```

### Three-Stage Release Pipeline

Releases run across three isolated jobs in [`.github/workflows/release.yml`](../.github/workflows/release.yml). Only the final `publish` job joins `environment: release` and holds `id-token: write`.

```mermaid
flowchart LR
    MAIN["Conventional Commit merged to main"] --> RP["Stage 1: release-please (App token, v5.0.4, no id-token)"]
    RP --> RPR["Release Please PR (triggers ci-gate and security-gate)"]
    RPR --> MERGE["Maintainer merges Release PR"]
    MERGE --> TAG["Tag vX.Y.Z created"]
    DISPATCH["workflow_dispatch (tag: vX.Y.Z)"] --> SMOKE
    TAG --> SMOKE["Stage 2: release-smoke (ubuntu/24, macos/22, windows/22, no cache)"]
    SMOKE --> PUB["Stage 3: publish (environment: release, id-token: write, no cache)"]
    PUB --> NPM["npm publish --provenance (OIDC)"]
    PUB --> MCP["MCP Registry github-oidc (6x15s retry)"]
```

### Scheduled Maintenance and Wiki Mirror

Weekly jobs audit code, dependencies, specs, and ADF schemas. Automated spec and schema PRs authenticate with the `jira-codemode-ci-bot` App token so they trigger required checks.

```mermaid
flowchart LR
    MON4["Monday 04:00 UTC"] --> SEC["security.yml (CodeQL, audit, zizmor)"]
    MON5["Monday 05:00 UTC"] --> CI["ci.yml (full 3-OS matrix)"]
    MON6["Monday 06:00 UTC"] --> SPEC["sync-jira-spec.yml (App token)"]
    MON7["Monday 07:00 UTC"] --> ADF["sync-adf-schema.yml (App token, hash-gated)"]
    WEEK["Weekly"] --> DEP["dependabot.yml (npm, actions, docker, 7-day cooldown)"]
    WIKIPUSH["Push to main (wiki/** or push-wiki.ts)"] --> WIKI["sync-wiki.yml (Node 24 direct, no pnpm install)"]

    SPEC --> BOTPR["Bot PR triggers ci-gate and security-gate"]
    ADF --> BOTPR
    DEP --> BOTPR
    WIKI --> GHWIKI["GitHub Wiki (GIT_CONFIG extraheader)"]
```

---

## Reference Tables

### Workflow Inventory

All six workflows run on GitHub-hosted runners and live in `.github/workflows/`. Standard `macos-latest` (`arm64`) runners are free and unlimited on public repositories; we scope `macos-latest` and `windows-latest` to `main` pushes, weekly schedules, `workflow_dispatch`, and every `release.yml` pre-publish gate to avoid shared-pool queue timeouts on PRs.

| Workflow                       | File                                                                                | Triggers and Schedules                                                           | Concurrency                                                       | Runner and Node                                                                                                                                                           | Job Timeouts                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **CI**                         | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)                           | `push: [main]`, `pull_request: [main]`, `cron: "0 5 * * 1"`, `workflow_dispatch` | `ci-${{ github.ref }}` (`cancel-in-progress` except `main`)       | `ubuntu-latest` (Node 22 in `quality`, Node 24 in `cross-platform-smoke`); adds `macos-latest` (Node 22) and `windows-latest` (Node 22) on `main`, schedule, and dispatch | `changes`: 5m, `hygiene`: 5m, `quality`: 15m, `docker-build`: 10m, `cross-platform-smoke`: 20m, `ci-gate`: 5m           |
| **Security**                   | [`.github/workflows/security.yml`](../.github/workflows/security.yml)               | `push: [main]`, `pull_request: [main]`, `cron: "0 4 * * 1"`, `workflow_dispatch` | `security-${{ github.ref }}` (`cancel-in-progress` except `main`) | `ubuntu-latest` (Node 22 in `supply-chain` via composite action)                                                                                                          | `changes`: 5m, `codeql`: 20m, `supply-chain`: 15m, `dependency-review`: 10m, `workflow-audit`: 10m, `security-gate`: 5m |
| **Release**                    | [`.github/workflows/release.yml`](../.github/workflows/release.yml)                 | `push: [main]`, `workflow_dispatch` (`tag` input)                                | `release` (`cancel-in-progress: false`)                           | `ubuntu-latest` (Node 24); `release-smoke` runs `ubuntu/24`, `macos/22`, `windows/22`                                                                                     | `release-please`: 10m, `release-smoke`: 20m, `publish`: 15m                                                             |
| **Sync Jira Cloud OAS3 Specs** | [`.github/workflows/sync-jira-spec.yml`](../.github/workflows/sync-jira-spec.yml)   | `cron: "0 6 * * 1"`, `workflow_dispatch`                                         | `sync-jira-spec`                                                  | `ubuntu-latest`                                                                                                                                                           | `sync-spec`: 15m                                                                                                        |
| **Sync ADF v1 JSON Schema**    | [`.github/workflows/sync-adf-schema.yml`](../.github/workflows/sync-adf-schema.yml) | `cron: "0 7 * * 1"`, `workflow_dispatch`                                         | `sync-adf-schema`                                                 | `ubuntu-latest`                                                                                                                                                           | `sync-adf`: 15m                                                                                                         |
| **Sync GitHub Wiki**           | [`.github/workflows/sync-wiki.yml`](../.github/workflows/sync-wiki.yml)             | `push: [main]` on `wiki/**` or `scripts/push-wiki.ts`, `workflow_dispatch`       | `sync-wiki-${{ github.ref }}` (`cancel-in-progress: false`)       | `ubuntu-latest` (Node 24 direct, no `pnpm install`)                                                                                                                       | `sync-wiki`: 10m                                                                                                        |

Shared building blocks:

- [`.github/actions/setup-pnpm-node/action.yml`](../.github/actions/setup-pnpm-node/action.yml): composite action that installs `pnpm` v12, configures Node.js, disables both `setup-node` `cache` (`package-manager-cache: false`) and `actions/cache` metadata caching when `inputs.cache != 'true' || env.ACT == 'true'`, and runs `pnpm install --frozen-lockfile`.
- [`.github/zizmor.yml`](../.github/zizmor.yml): disables the `self-repository` rule because `actionlint v1.7.12` and `act v0.2.99` reject `$/...` local action syntax.
- [`scripts/ci/check-tracked-secrets.mjs`](../scripts/ci/check-tracked-secrets.mjs): checks `git ls-files` for `.env`, `.env.*` (except `.env.example`), `.dev.vars`, and `.npmrc`. Run locally via `pnpm run check:secrets`.
- [`scripts/ci/check-ste100.py`](../scripts/ci/check-ste100.py): checks `AGENTS.md` and `skills/**/*.md` against Strict ASD-STE100 rules. Run locally via `pnpm run check:ste100`.
- [`.actrc`](../.actrc): maps `ubuntu-latest` to `catthehacker/ubuntu:act-latest` for non-interactive `act` runs.

### Least-Privilege Permissions Matrix

Every workflow sets top-level `permissions: {}`. Jobs grant only the permissions listed below.

| Workflow              | Top-Level | Job                                                                     | Job Permissions                                             | Notes                                                                                             |
| --------------------- | --------- | ----------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `ci.yml`              | `{}`      | `changes`, `hygiene`, `quality`, `docker-build`, `cross-platform-smoke` | `contents: read`                                            | `persist-credentials: false` on checkout                                                          |
| `ci.yml`              | `{}`      | `ci-gate`                                                               | `{}`                                                        | Aggregates `changes`, `hygiene`, `quality`, `docker-build`, and `cross-platform-smoke`            |
| `security.yml`        | `{}`      | `changes`, `supply-chain`, `dependency-review`                          | `contents: read`                                            | `dependency-review` omits `comment-summary-in-pr` so fork PRs pass without `pull-requests: write` |
| `security.yml`        | `{}`      | `codeql`                                                                | `actions: read`, `contents: read`, `security-events: write` | Uploads CodeQL SARIF                                                                              |
| `security.yml`        | `{}`      | `workflow-audit`                                                        | `contents: read`, `security-events: write`                  | Uploads `zizmor` SARIF on `push` / `schedule` / `workflow_dispatch`; annotations only on PRs      |
| `security.yml`        | `{}`      | `security-gate`                                                         | `{}`                                                        | Aggregates `changes`, `codeql`, `supply-chain`, `dependency-review`, and `workflow-audit`         |
| `release.yml`         | `{}`      | `release-please`                                                        | `{}`                                                        | Mints App token; holds no `id-token`                                                              |
| `release.yml`         | `{}`      | `release-smoke`                                                         | `contents: read`                                            | 3-OS pre-publish gate, `cache: "false"`                                                           |
| `release.yml`         | `{}`      | `publish`                                                               | `contents: read`, `id-token: write`                         | Runs in `environment: release`, `cache: "false"`                                                  |
| `sync-jira-spec.yml`  | `{}`      | `sync-spec`                                                             | `contents: read`                                            | Pushes branch and opens PR via App token                                                          |
| `sync-adf-schema.yml` | `{}`      | `sync-adf`                                                              | `contents: read`                                            | Pushes branch and opens PR via App token                                                          |
| `sync-wiki.yml`       | `{}`      | `sync-wiki`                                                             | `contents: write`                                           | Passes `GITHUB_TOKEN` via `GIT_CONFIG_*` `http.extraheader`                                       |

### Authentication, Secrets, Variables, and OIDC Matrix

| Credential                 | Type                            | Where Used                                                                    | Scope and Purpose                                                                                                             |
| -------------------------- | ------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `RELEASE_BOT_APP_ID`       | Repository variable (`vars.*`)  | `release.yml` (`release-please`), `sync-jira-spec.yml`, `sync-adf-schema.yml` | Numeric App ID for `jira-codemode-ci-bot`                                                                                     |
| `RELEASE_BOT_PRIVATE_KEY`  | Repository secret (`secrets.*`) | `release.yml` (`release-please`), `sync-jira-spec.yml`, `sync-adf-schema.yml` | Private key PEM used to mint short-lived App tokens (`Contents: R/W`, `Pull requests: R/W`, `Metadata: R`)                    |
| `GITHUB_TOKEN`             | Built-in ephemeral token        | `sync-wiki.yml` (`contents: write`), read-only elsewhere                      | Repository default is `read` with `can_approve_pull_request_reviews: false`                                                   |
| npm Trusted Publisher OIDC | Keyless (`id-token: write`)     | `release.yml` (`publish`, `environment: release`)                             | Publishes `@jatkeshave/jira-codemode-mcp` with provenance                                                                     |
| MCP Registry `github-oidc` | Keyless (`id-token: write`)     | `release.yml` (`publish`, `environment: release`)                             | Authenticates `mcp-publisher` (`v1.8.43`, cached under `.cache/bin/<version>/`, fail-closed SHA-256) to publish `server.json` |

**Fork PR guarantee**: Pull requests from forks receive read-only `GITHUB_TOKEN` permissions and zero repository secrets, App keys, or `environment: release` access.

### Automated Maintenance Schedules and Dependabot

| Automation                    | File                                                  | Schedule         | Cooldown / Gate                                               | Labels / Branch                                     |
| ----------------------------- | ----------------------------------------------------- | ---------------- | ------------------------------------------------------------- | --------------------------------------------------- |
| Security scan                 | `.github/workflows/security.yml`                      | Monday 04:00 UTC | Full CodeQL, audit, and `zizmor` SARIF                        | N/A                                                 |
| Full 3-OS CI                  | `.github/workflows/ci.yml`                            | Monday 05:00 UTC | Forces `code`, `docker`, `workflows` to `true`                | N/A                                                 |
| Jira OAS3 spec sync           | `.github/workflows/sync-jira-spec.yml`                | Monday 06:00 UTC | Runs `lint`, `typecheck`, `test`, `build` before PR           | `dependencies`, `openapi` (`chore/sync-jira-specs`) |
| ADF v1 schema sync            | `.github/workflows/sync-adf-schema.yml`               | Monday 07:00 UTC | Content-hash gated; runs `lint`, `typecheck`, `test`, `build` | `dependencies`, `skills` (`chore/sync-adf-schema`)  |
| Dependabot (`npm`)            | [`.github/dependabot.yml`](../.github/dependabot.yml) | Weekly           | `cooldown.default-days: 7`, limit 10 PRs                      | `dependencies` (`chore(deps)`)                      |
| Dependabot (`github-actions`) | [`.github/dependabot.yml`](../.github/dependabot.yml) | Weekly           | `cooldown.default-days: 7`, limit 5 PRs                       | `ci`, `dependencies` (`ci(deps)`)                   |
| Dependabot (`docker`)         | [`.github/dependabot.yml`](../.github/dependabot.yml) | Weekly           | `cooldown.default-days: 7`, limit 3 PRs                       | `docker`, `dependencies` (`build(deps)`)            |

### Quality-Gate Parity Matrix

| Check                                                    | `.husky/` Hooks              | `ci.yml`                          | `security.yml`              | `release.yml` (`release-smoke`) | `sync-jira-spec.yml` | `sync-adf-schema.yml` |
| -------------------------------------------------------- | ---------------------------- | --------------------------------- | --------------------------- | ------------------------------- | -------------------- | --------------------- |
| Staged / tracked secrets (`.env`, `.dev.vars`, `.npmrc`) | `pre-commit`                 | `hygiene`                         | `supply-chain`              | —                               | —                    | —                     |
| Conventional Commits (`commitlint`)                      | `commit-msg`                 | —                                 | —                           | —                               | —                    | —                     |
| ASD-STE100 check (`AGENTS.md`, `skills/**/*.md`)         | Manual (`check:ste100`)      | `hygiene`                         | —                           | —                               | —                    | —                     |
| `actionlint` (`v1.7.12`) + `zizmor` (`v0.9.2`)           | —                            | `hygiene`                         | `workflow-audit` (`zizmor`) | —                               | —                    | —                     |
| Biome lint (`pnpm run lint`)                             | `pre-commit` (`lint-staged`) | `quality`                         | —                           | Linux leg                       | Yes                  | Yes                   |
| TypeScript (`pnpm run typecheck`)                        | `pre-commit`                 | `quality`                         | —                           | Linux leg                       | Yes                  | Yes                   |
| Vitest (`pnpm test` / `test:coverage`)                   | `pre-push` (`test`)          | `quality` (`test:coverage`)       | —                           | Linux leg (`test`)              | Yes (`test`)         | Yes (`test`)          |
| Vite 8 build (`pnpm run build`)                          | —                            | `quality`                         | —                           | All 3 OSes                      | Yes                  | Yes                   |
| Skill bundle diff (`build:skill`)                        | —                            | `quality`                         | —                           | Linux leg                       | —                    | Yes (via `sync:adf`)  |
| Tarball check + `.npmrc` exclusion (`test:pack`)         | —                            | `quality`, `cross-platform-smoke` | —                           | All 3 OSes                      | —                    | —                     |
| MCP `server.json` validation (`validate:mcp`)            | —                            | `quality`                         | —                           | Linux leg                       | —                    | —                     |
| Worker bundle check (`wrangler deploy --dry-run`)        | —                            | `quality`                         | —                           | Linux leg                       | —                    | —                     |
| Container build, smoke (`--version`), Trivy scan         | —                            | `docker-build`                    | —                           | —                               | —                    | —                     |
| CodeQL (`javascript-typescript`)                         | —                            | —                                 | `codeql`                    | —                               | —                    | —                     |
| `pnpm audit --audit-level=high`                          | —                            | —                                 | `supply-chain`              | —                               | —                    | —                     |
| PR dependency diff (`dependency-review`)                 | —                            | —                                 | `dependency-review`         | —                               | —                    | —                     |

### Pinned GitHub Actions

All actions pin a 40-character commit SHA and run on `node24`, composite steps, or containers.

| Action                                | Version   | Commit SHA                                 | Runtime     |
| ------------------------------------- | --------- | ------------------------------------------ | ----------- |
| `actions/checkout`                    | `v7.0.1`  | `3d3c42e5aac5ba805825da76410c181273ba90b1` | `node24`    |
| `actions/setup-node`                  | `v7.2.0`  | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | `node24`    |
| `actions/cache`                       | `v6.1.0`  | `55cc8345863c7cc4c66a329aec7e433d2d1c52a9` | `node24`    |
| `actions/create-github-app-token`     | `v3.5.0`  | `acaece7d8da19e4b5d04e168913c70a76932682e` | `node24`    |
| `actions/dependency-review-action`    | `v5.0.1`  | `bbc44d14a204704ccc493733616cd1e93a0321ec` | `node24`    |
| `pnpm/action-setup`                   | `v6.1.1`  | `73e46992e05b19abd31f2f3c20e0e7370d762115` | `node24`    |
| `googleapis/release-please-action`    | `v5.0.4`  | `27f1e904f8f8f51ba798e71484ab92895a74d0dc` | `node24`    |
| `peter-evans/create-pull-request`     | `v8.1.4`  | `197560e40247a4a511e4a792e6dbcfbcabd37b03` | `node24`    |
| `github/codeql-action/{init,analyze}` | `v4.39.7` | `536ab0cf61cdc964bbc218ac93b5274e7c297b2c` | `node24`    |
| `zizmorcore/zizmor-action`            | `v0.9.2`  | `1b4550e929643b8b26a62303c6bd64814271a4f1` | `composite` |
| `aquasecurity/trivy-action`           | `v0.36.0` | `ed142fd0673e97e23eac54620cfb913e5ce36c25` | `composite` |

`hygiene` also installs checksum-verified `actionlint` `v1.7.12` (`8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8`) and runs `zizmor-action@v0.9.2` (`advanced-security: "false"`, `annotations: "true"`, `online-audits: "false"`). [`Dockerfile`](../Dockerfile) pins both `node:22-slim` and `ghcr.io/pnpm/pnpm:12` by digest with Corepack removed and `--chown=node:node` runtime copies.

---

## Local Testing with `act`

### Prerequisites

- Docker running locally
- `act` installed (`v0.2.99` or newer)
- Committed [`.actrc`](../.actrc) mapping `-P ubuntu-latest=catthehacker/ubuntu:act-latest`

### Common Commands

```bash
# List all workflows and jobs
act --list

# Dry-run workflow graphs without starting containers
act -n -W .github/workflows/ci.yml
act -n -W .github/workflows/security.yml
act -n -W .github/workflows/release.yml
act -n -W .github/workflows/sync-wiki.yml
act workflow_dispatch -n -W .github/workflows/sync-jira-spec.yml
act workflow_dispatch -n -W .github/workflows/sync-adf-schema.yml

# Run Linux CI and security jobs locally
act -W .github/workflows/ci.yml -j hygiene
act -W .github/workflows/ci.yml -j quality
act -W .github/workflows/security.yml -j supply-chain

# Re-run using cached action checkouts (offline)
act --action-offline-mode -W .github/workflows/ci.yml -j hygiene
```

### Known Limitations

| Area                                     | Behavior under `act`                                                            | Workaround                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| macOS / Windows matrices                 | Unsupported; `act` runs Linux containers only                                   | Verify 3-OS jobs on GitHub (`main` push or `release-smoke`)                                                  |
| GitHub OIDC (`id-token: write`)          | Cannot mint OIDC tokens for npm or MCP Registry                                 | Run `pnpm run validate:mcp` locally; test publishing in `release.yml`                                        |
| CodeQL SARIF upload                      | Cannot upload to GitHub Security tab                                            | Run `security.yml` on GitHub                                                                                 |
| Security / container actions under `act` | `zizmor-action` and `trivy-action` are skipped when `env.ACT == 'true'`         | Run `docker build` / `docker run --rm jira-codemode-mcp:ci-test --version` locally; full scan runs on GitHub |
| Actions cache                            | Skipped automatically when `env.ACT == 'true'` (`package-manager-cache: false`) | Expected; runs clean install without cache service errors                                                    |
| App token minting                        | Fails without local App credentials                                             | Leave `RELEASE_BOT_*` unset locally; validate sync scripts directly                                          |
| Wiki push                                | Does not push to remote Wiki without `GITHUB_TOKEN`                             | Run `node scripts/push-wiki.ts --dry-run`                                                                    |

---

## Runbooks and Troubleshooting

### Standard PR to Publish Flow

1. Open a PR using a Conventional Commits title (`feat:`, `fix:`, `chore:`, etc.).
2. Confirm `ci-gate` and `security-gate` pass, then merge to `main`.
3. `release-please` runs with the `jira-codemode-ci-bot` App token and opens or updates the Release PR (`package.json`, `server.json`, `CHANGELOG.md`).
4. Verify the Release PR passes `ci-gate` and `security-gate`.
5. Merge the Release PR. Release Please creates tag `vX.Y.Z` and triggers `release-smoke` across Linux, macOS, and Windows (no cache).
6. When `release-smoke` passes, `publish` runs inside `environment: release` (no cache), publishes to npm with `--provenance`, and publishes `server.json` to the Official MCP Registry.

### Re-publishing an Existing Tag

Use this when `publish` fails after Release Please already created the tag:

1. Open **Actions -> Release -> Run workflow**.
2. Set `tag` to the exact existing tag (must match `^v[0-9]+\.[0-9]+\.[0-9]+$`, for example `v0.2.3`).
3. The workflow skips `release-please`, runs the 3-OS `release-smoke` gate on `refs/tags/v0.2.3`, and runs `publish`.

### Rotating `RELEASE_BOT_PRIVATE_KEY`

1. Open GitHub App settings for `jira-codemode-ci-bot` (`Settings -> Developer settings -> GitHub Apps`).
2. Generate a new private key PEM and download it.
3. Update the repository secret `RELEASE_BOT_PRIVATE_KEY` with the new PEM contents.
4. Trigger **Actions -> Sync Jira Cloud OAS3 Specs -> Run workflow** (or **Sync ADF v1 JSON Schema**) to confirm token minting succeeds.
5. Revoke the old private key in GitHub App settings.
6. Delete the local PEM file immediately.

### MCP Registry npm-Propagation Retries and Recovery

After `pnpm publish`, npm metadata can take tens of seconds to propagate before the Official MCP Registry accepts `server.json`. The `publish` job retries `mcp-registry.ts publish` up to 6 times with a 15-second wait (90 seconds total).

If all 6 attempts fail:

1. Check package visibility on npm:

   ```bash
   npm view @jatkeshave/jira-codemode-mcp@<version> version
   ```

2. Once npm returns the version, either re-run the **Release** workflow via `workflow_dispatch` with `tag: v<version>` or publish manually:

   ```bash
   pnpm run login:mcp github
   pnpm run publish:mcp
   ```

### First-Time GitHub Wiki Initialization and Dry Run

Before `sync-wiki.yml` can push to a new repository wiki, initialize the Wiki once in the GitHub UI (**Wiki** tab -> **Create the first page** -> save).

Verify wiki processing locally without pushing (uses native Node.js 24, no `pnpm install`):

```bash
node scripts/push-wiki.ts --dry-run
```

In CI, `scripts/push-wiki.ts` passes `GITHUB_TOKEN` through `GIT_CONFIG_COUNT=1` and `http.https://github.com/.extraheader` in the subprocess environment instead of embedding tokens in the URL or CLI arguments, and redacts any authorization headers from `stderr`.

### Manual Release Fallback and Cloudflare Workers Deploy

Use the manual fallback only if GitHub Actions publishing is unavailable. Authenticate with npm (browser WebAuthn/2FA) and the MCP Registry first:

```bash
pnpm run login:mcp github
pnpm run release
```

**Cloudflare Workers**: CI verifies the Worker bundle with `pnpm exec wrangler deploy --dry-run` in `quality` and `release-smoke`. Production Worker deployment stays manual (`pnpm exec wrangler deploy`); see [Cloudflare Workers Deployment](../wiki/Cloudflare-Workers-Deployment.md).

---

## Repository Security Posture Reference

| Control                     | Target Configuration                                                                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub App                  | `jira-codemode-ci-bot` — webhooks disabled, installed only on `jatkeshave/jira-codemode-mcp`, permissions `Contents: Read and write`, `Pull requests: Read and write`, `Metadata: Read-only` |
| Deployment Environment      | `release` — restricted to `main` branch and `v*` tags                                                                                                                                        |
| npmjs.com Trusted Publisher | GitHub Actions publisher for `jatkeshave/jira-codemode-mcp`, workflow `release.yml`, environment `release`                                                                                   |
| `main` Branch Ruleset       | Require PR before merging, require status checks `ci-gate` and `security-gate`, block force pushes, restrict deletions                                                                       |
| `v*` Tag Ruleset            | Block non-admin tag deletions and force updates                                                                                                                                              |
| Actions Workflow Token      | `default_workflow_permissions: read`, `can_approve_pull_request_reviews: false`                                                                                                              |
| Actions Pinning Policy      | `sha_pinning_required: true`                                                                                                                                                                 |
| Code Security               | Dependency graph, Dependabot alerts, Dependabot security updates, Secret scanning, and Push protection enabled                                                                               |
