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

## Recommended Companion Skill (`jira-codemode-adf`)

Jira Cloud Platform v3 OAS3 specifications omit JSON Schemas for `Comment.body` and issue `description` fields. Pair your MCP client configuration with the progressive [`jira-codemode-adf`](Atlassian-Document-Format-Skill) skill so your agent generates valid ADF `version: 1` documents without bloating the MCP tool context (~1,000 tokens).

### Install via `npx` or `pnx`

```bash
# Install for the current project
npx skills add jatkeshave/jira-codemode-mcp
pnx skills add jatkeshave/jira-codemode-mcp

# Install only jira-codemode-adf, or install globally (-g) for all projects
npx skills add jatkeshave/jira-codemode-mcp@jira-codemode-adf
npx skills add jatkeshave/jira-codemode-mcp@jira-codemode-adf -g
pnx skills add jatkeshave/jira-codemode-mcp@jira-codemode-adf -g
```

### Workspace Discovery & Manual Client Setup

- **Repo clones**: `.agents/skills.json` (`{"entries":[{"path":"skills"}]}`) exposes `skills/jira-codemode-adf/SKILL.md` automatically.
- **Manual setup**: For clients that do not use the `skills` CLI, copy `skills/jira-codemode-adf/` into your client's project or global skills directory (e.g., `.agents/skills/jira-codemode-adf`, `.claude/skills/jira-codemode-adf`, `~/.agents/skills/jira-codemode-adf`, or `~/.gemini/antigravity/skills/jira-codemode-adf`).
- **Pre-flight CLI**: Run `node <skill-dir>/scripts/adf-cli.mjs validate [file.json] [--json]` (reads `stdin` if omitted) or `node <skill-dir>/scripts/adf-cli.mjs export [file.json] --format <text|markdown|html>` from any directory with zero extra dependencies.

See the [Atlassian Document Format Skill](Atlassian-Document-Format-Skill) guide for full schema, endpoint, and trap details.

---

## Local Streamable HTTP Mode

If a client prefers HTTP over `stdio`, launch `jira-codemode-mcp` as a local HTTP server bound to `127.0.0.1`:

```bash
npx -y @jatkeshave/jira-codemode-mcp --transport http --port 3000
```

The MCP endpoint is served at `http://127.0.0.1:3000/mcp`.
