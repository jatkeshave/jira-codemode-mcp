# Client Setup Guides

`jira-codemode-mcp` requires **Node.js `>=22.0.0`** and runs over `stdio` (default) or local Streamable HTTP (`--transport http --port 3000`). Both `npx -y @jatkeshave/jira-codemode-mcp` and `pnx @jatkeshave/jira-codemode-mcp` (`pnpm` v12) work without interactive build-script prompts.

## Spec Selection & Read-Only Flags

Pass optional CLI flags inside `"args"`:

- Restrict loaded specs: `["-y", "@jatkeshave/jira-codemode-mcp", "--specs", "platform,agile"]`
- Enforce read-only mode: `["-y", "@jatkeshave/jira-codemode-mcp", "--read-only"]`

---

## Claude Desktop

Config file location:

- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Linux**: `~/.config/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

Using `npx`:

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token",
        "JIRA_SPECS": "platform,agile,jsm",
        "JIRA_READ_ONLY": "false"
      }
    }
  }
}
```

Using `pnx`:

```json
{
  "mcpServers": {
    "jira": {
      "command": "pnx",
      "args": ["@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

---

## Claude Code

Register via the CLI (`npx` or `pnx`):

```bash
claude mcp add jira \
  -e JIRA_BASE_URL="https://your-domain.atlassian.net" \
  -e JIRA_EMAIL="you@example.com" \
  -e JIRA_API_TOKEN="your-atlassian-api-token" \
  -- npx -y @jatkeshave/jira-codemode-mcp
```

```bash
claude mcp add jira \
  -e JIRA_BASE_URL="https://your-domain.atlassian.net" \
  -e JIRA_EMAIL="you@example.com" \
  -e JIRA_API_TOKEN="your-atlassian-api-token" \
  -- pnx @jatkeshave/jira-codemode-mcp
```

Or commit a project `.mcp.json` (never place real tokens directly in committed files; reference environment variables or use local user scope):

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "${JIRA_BASE_URL}",
        "JIRA_EMAIL": "${JIRA_EMAIL}",
        "JIRA_API_TOKEN": "${JIRA_API_TOKEN}"
      }
    }
  }
}
```

---

## Cursor

Config file: `~/.cursor/mcp.json` (global) or `.cursor/mcp.json` (project).

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

With `pnx`, set `"command": "pnx"` and `"args": ["@jatkeshave/jira-codemode-mcp"]`.

---

## VS Code

Config file: `.vscode/mcp.json` (uses `"servers"` and `"type": "stdio"`):

```json
{
  "servers": {
    "jira": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

With `pnx`:

```json
{
  "servers": {
    "jira": {
      "type": "stdio",
      "command": "pnx",
      "args": ["@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

---

## Windsurf

Config file: `~/.codeium/windsurf/mcp_config.json`.

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token"
      }
    }
  }
}
```

---

## Antigravity

Config file: `~/.gemini/antigravity/mcp_config.json`.

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@jatkeshave/jira-codemode-mcp"],
      "env": {
        "JIRA_BASE_URL": "https://your-domain.atlassian.net",
        "JIRA_EMAIL": "you@example.com",
        "JIRA_API_TOKEN": "your-atlassian-api-token",
        "JIRA_SPECS": "platform,agile,jsm",
        "JIRA_READ_ONLY": "false"
      }
    }
  }
}
```

---

## Recommended Companion Skills (`jira-cloud` & `atlassian-adf`)

Pair your MCP client configuration with the two progressive-disclosure skills from [`jatkeshave/skills`](https://github.com/jatkeshave/skills) while keeping MCP `tools/list` overhead at **~1.4k–1.5k tokens**:

- [`jira-cloud`](https://github.com/jatkeshave/skills/tree/main/skills/jira-cloud): Platform v3, Software Agile, and JSM multi-API workflows (split `createmeta`, transition pre-checks, pagination, and uploads).
- [`atlassian-adf`](Atlassian-Document-Format-Skill): ADF `version: 1` schema validation for untyped OAS3 fields (`Comment.body`, `description`), Platform v3 vs. JSM plain-string rules, and `adf-cli.mjs`.

### Install via `npx` or `pnx`

```bash
# Install for the current project
npx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf
pnx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf

# Install globally (-g) for all projects
npx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf -g
pnx skills add jatkeshave/skills@jira-cloud jatkeshave/skills@atlassian-adf -g
```

### Manual Client Setup

- **Manual setup**: For clients that do not use the `skills` CLI, copy [`skills/jira-cloud/`](https://github.com/jatkeshave/skills/tree/main/skills/jira-cloud) and [`skills/atlassian-adf/`](https://github.com/jatkeshave/skills/tree/main/skills/atlassian-adf) from [`jatkeshave/skills`](https://github.com/jatkeshave/skills) into your client's project or global skills directory (e.g., `.agents/skills/`, `.claude/skills/`, `~/.agents/skills/`, or `~/.gemini/antigravity/skills/`).
- **Pre-flight CLI**: Run `node <skill-dir>/scripts/adf-cli.mjs validate [file.json] [--json]` (reads `stdin` if omitted) or `node <skill-dir>/scripts/adf-cli.mjs export [file.json] --format <text|markdown|html>` from any directory with zero extra dependencies.

See the [Atlassian Document Format Skill](Atlassian-Document-Format-Skill) guide for full schema, endpoint, and trap details.

---

## Local Streamable HTTP Mode

If a client prefers HTTP over `stdio`, launch `jira-codemode-mcp` as a local HTTP server bound to `127.0.0.1`:

```bash
npx -y @jatkeshave/jira-codemode-mcp --transport http --port 3000
```

The MCP endpoint is served at `http://127.0.0.1:3000/mcp`.
