# Security Policy

## Supported Versions

Security updates are provided for the latest minor release line of `@jatkeshave/jira-codemode-mcp`.

| Version   | Supported |
| --------- | --------- |
| `0.2.x`   | Yes       |
| `< 0.2.0` | No        |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues or pull requests.

Instead, report security issues privately using GitHub Security Advisories:

- <https://github.com/jatkeshave/jira-codemode-mcp/security/advisories/new>

Include as much of the following as possible:

- Affected version and transport (`stdio`, `http`, or Cloudflare Workers)
- Reproduction steps or proof of concept
- Potential impact (for example, sandbox escape, SSRF bypass, secret exposure, or read-only bypass)

We aim to acknowledge reports within 48 hours and provide a fix or mitigation timeline once the issue is reproduced.

## Security Architecture

`@jatkeshave/jira-codemode-mcp` enforces defense-in-depth between untrusted LLM-generated Code Mode scripts and your Jira Cloud credentials:

1. **Zero-Secret Sandbox Isolation**:
   - Local CLI execution runs untrusted scripts in a child process under Node.js 22+ `--permission` (`env: {}`, restricted read-only FS scope, zero FS write/child-process/worker permissions, heap cap, and `SIGKILL` timeout) inside a fresh `vm.createContext` compartment with `fetch` and `WebSocket` deleted.
   - Cloudflare Workers execution uses `DynamicWorkerExecutor` with `globalOutbound: null`, blocking direct outbound network calls from isolate code.
2. **Host-Side Credential Custody & SSRF Origin Locking**:
   - Jira credentials (`JIRA_API_TOKEN`, `JIRA_ACCESS_TOKEN`, `JIRA_PAT`) remain exclusively on the host requester and never cross into sandbox memory or IPC payloads.
   - Every `codemode.request({ path })` call is validated against `resolveJiraOrigin(auth)`, rejecting absolute URLs (`http://`, `https://`, `//`), backslashes, and `..` path traversal attempts.
3. **Read-Only Guard (`--read-only` / `JIRA_READ_ONLY=true`)**:
   - Mutating HTTP methods (`POST`, `PUT`, `PATCH`, `DELETE`) are blocked unless the path is in the read-only JQL/expression allowlist (such as `POST /rest/api/3/search/jql`).
4. **Secret File & Package Hygiene**:
   - `.env`, `.env.*` (except `.env.example`), `.dev.vars`, and `.npmrc` are ignored by `.gitignore`, rejected by `.husky/pre-commit`, checked by `pnpm run check:secrets` (`scripts/ci/check-tracked-secrets.mjs`), and excluded from npm tarballs (`package.json#files` and `scripts/smoke-pack.ts`).
5. **Automated CI/CD Security Checks**:
   - [`.github/workflows/security.yml`](./.github/workflows/security.yml) runs CodeQL (`javascript-typescript`), `pnpm audit --audit-level=high`, `dependency-review` on PRs, `zizmor` workflow auditing, and tracked-secret checks.
   - See [`docs/CI_CD.md`](./docs/CI_CD.md) for the full permissions matrix, SHA-pinned action inventory, OIDC `release` environment binding, and repository security posture.
