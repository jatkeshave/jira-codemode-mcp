## Summary

<!-- Describe what this pull request changes and why. -->

## Type of Change

- [ ] `feat`: New feature
- [ ] `fix`: Bug fix
- [ ] `docs`: Documentation or wiki update
- [ ] `refactor`: Code refactoring without behavior changes
- [ ] `test`: Test additions or fixes
- [ ] `chore` / `ci` / `build`: Tooling, dependencies, or CI/CD

## Verification Checklist

- [ ] `pnpm run lint` passes
- [ ] `pnpm run typecheck` passes
- [ ] `pnpm test` passes
- [ ] `pnpm run build` passes
- [ ] `pnpm run test:pack` passes (`.env` excluded, `npx` & `pnx` smoke tests pass)
- [ ] `pnpm run validate:mcp` passes (if `server.json` changed)
- [ ] `ste-lint.py` passes (if `AGENTS.md` or rule/skill files changed)
- [ ] No `.env`, `.env.*`, `.dev.vars`, or credentials are staged or committed
