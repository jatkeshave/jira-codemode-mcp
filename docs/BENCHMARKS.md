# Benchmarks

**Last benchmarked:** 2026-12-26

## Brief

Yes. `@jatkeshave/jira-codemode-mcp` speeds up multi-step Jira workflows and cuts token spend across both tool schemas and responses.

In live tests on a Jira Cloud site (project `SCRUM`, 4 existing issues, 1 board, 2 sprints), `jira-codemode-mcp@0.2.2` replaced 75 sequential calls from `sooperset/mcp-atlassian@3.4.17` with 16 `execute` calls across 16 shared multi-step workflows. Total wall-clock time fell by **43.2%**, response bytes fell by **96.6%**, pure tool I/O tokens fell by **75.6%**, and modeled per-task agent input tokens fell by **98.1%**.

Single isolated lookups tell a narrower story. On 19 one-to-one read calls, median latency rose from **311 ms** to **414 ms** because each `execute` call starts a Node.js `--permission` sandbox. Use Code Mode when agents chain calls, filter large Jira payloads, or need coverage across all 812 Jira Cloud endpoints.

| Metric (16 Shared Workflows: `W01`–`W15`, `W18`)    | `sooperset/mcp-atlassian@3.4.17` |  `jira-codemode-mcp@0.2.2` |     Change |
| :-------------------------------------------------- | -------------------------------: | -------------------------: | ---------: |
| Upfront `tools/list` schema (write-capable)         |         18,761 tokens (63 tools) | **1,423 tokens (2 tools)** | **−92.4%** |
| Total MCP tool calls (LLM round-trips)              |                               75 |                     **16** | **−78.7%** |
| Measured wall-clock latency (no LLM think time)     |                        44,058 ms |              **25,006 ms** | **−43.2%** |
| Response payload sent back to model                 |                         74,891 B |                **2,558 B** | **−96.6%** |
| Pure tool I/O tokens (`req + res`)                  |                           19,492 |                  **4,763** | **−75.6%** |
| Modeled agent input tokens (`calls × schema + I/O`) |                        1,426,567 |                 **27,531** | **−98.1%** |

---

## Visual Summary

![Upfront MCP Context Overhead](./assets/benchmark-upfront-context.svg)

![Multi-Step Workflow Comparison](./assets/benchmark-workflow-comparison.svg)

![Single-Call Latency Trade-Off vs. Multi-Step Speedup](./assets/benchmark-latency-and-parity.svg)

---

## Methodology

We ran every benchmark over warm `stdio` sessions on Node.js `v26.15.1` against a live Jira Cloud site (`SCRUM` project, 4 existing issues, 1 board, 2 sprints). Every write benchmark created temporary issues or versions prefixed with `[BENCH]` and deleted them inside a `finally` block. A post-run sweep confirmed `0` leftover `[BENCH]` issues and `0` leftover `[BENCH]` versions.

### Servers Tested

| Server                          | Version  | Mode                                         | Live Calls? | Notes                                                                                                                                                  |
| :------------------------------ | :------- | :------------------------------------------- | :---------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@jatkeshave/jira-codemode-mcp` | `0.2.2`  | `stdio` (`dist/cli.js`)                      | Yes         | 2 tools (`search`, `execute`) covering 812 Jira Cloud endpoints across 563 paths                                                                       |
| `sooperset/mcp-atlassian`       | `3.4.17` | `stdio` (`uvx mcp-atlassian`)                | Yes         | Standard one-tool-per-endpoint open-source Jira MCP (38 read-only, 63 full)                                                                            |
| Atlassian Official Remote MCP   | `1.0.0`  | Streamable HTTP (`mcp.atlassian.com/v2/mcp`) | Schema only | Returned `401` for standard API tokens (`"You don't have permission to connect via API token."`); requires interactive OAuth 2.1 or org-admin approval |

### Token Formulas

- **Estimated tokens:** `ceil(UTF-8 bytes / 4)`. This heuristic stays vendor-neutral across tokenizers.
- **Pure tool I/O tokens:** `ceil((request_bytes + response_bytes) / 4)`.
- **Modeled agent input tokens:** `calls × upfront_schema_tokens + io_tokens`.

This model is conservative. It counts each tool payload once rather than compounding historical tool results across every subsequent LLM turn. Real multi-turn sessions re-send prior outputs on each turn, which widens the gap further.

### Fair Comparison Rules and Limitations

- **Single-call timings** report the median of 3 warm runs per read endpoint (`P01`–`P19`). Multi-step read workflows report the median of 2 runs. Write workflows (`P20`, `W10`–`W15`) report 1 full create-to-delete run.
- **LLM thinking time is excluded.** Wall-clock figures measure only MCP transport, server code, sandbox startup, and Jira Cloud HTTP latency. Skipping 59 extra LLM round-trips across `W01`–`W15` adds further real-world speedup.
- **Request bytes are larger in Code Mode.** Across the 16 shared workflows, Code Mode sent `16,474 B` of short JavaScript scripts versus `3,046 B` of JSON arguments in `mcp-atlassian`. The net savings come from shrinking responses (`−96.6%`) and eliminating repeated schema turns.
- **Discovery step trade-off.** When an agent does not know an endpoint path, it makes one extra `search` call (`~1,423` schema tokens plus `~200–400 ms`), as measured in `W16`. Even if every single one of the 16 workflows added a `search` call, total calls would still drop from 75 to 32 (`−57.3%`) and modeled input tokens from 1.43M to ~52k (`−96.4%`).
- **Site licensing.** The test site reported `licensedForUse: false` on `/rest/servicedeskapi/info`, so benchmarks cover Platform v3 and Agile workflows rather than JSM queues.

---

## Upfront Context and Compounding Cost

MCP clients re-send the server's `tools/list` schema on every LLM turn. A smaller schema saves tokens on turn 1 and compounds on every follow-up turn.

| Configuration                                  | Exposed Tools | Jira Ops Covered | Handshake | `tools/list` Bytes | Est. Tokens / Turn | 10-Turn Schema Cost | vs. Code Mode |
| :--------------------------------------------- | ------------: | ---------------: | --------: | -----------------: | -----------------: | ------------------: | ------------: |
| `jira-codemode-mcp` (read-only)                |             2 |              812 |    144 ms |            5,692 B |              1,423 |              14,230 |          1.0× |
| `jira-codemode-mcp` (full)                     |             2 |              812 |    139 ms |            5,692 B |              1,423 |              14,230 |          1.0× |
| `sooperset/mcp-atlassian` (read-only)          |            38 |               38 |    901 ms |           40,814 B |             10,204 |             102,040 |          7.2× |
| Atlassian Official MCP v2 (Jira + core subset) |            14 |  Dynamic catalog |    858 ms |           51,497 B |             12,875 |             128,750 |          9.0× |
| `sooperset/mcp-atlassian` (full)               |            63 |               63 |    909 ms |           75,043 B |             18,761 |             187,610 |         13.2× |
| Atlassian Official MCP v2 (default)            |            26 |  Dynamic catalog |    858 ms |           90,562 B |             22,641 |             226,410 |         15.9× |

---

## Part 1: One-to-One Tool Parity (`P01`–`P20`)

These 20 checks run the same logical operation once on each server. One-to-one tests verify functional parity rather than multi-step speedups. Every check passed on both servers (`20/20` parity).

| ID    | Operation                               | `mcp-atlassian` ms | Code Mode ms | `mcp-atlassian` res B | Code Mode res B | `mcp-atlassian` I/O tok | Code Mode I/O tok | Parity |
| :---- | :-------------------------------------- | -----------------: | -----------: | --------------------: | --------------: | ----------------------: | ----------------: | :----- |
| `P01` | Get current user profile                |                613 |      **413** |                   390 |             145 |                     108 |                99 | Pass   |
| `P02` | List all projects                       |            **299** |          381 |                   174 |             105 |                      44 |                89 | Pass   |
| `P03` | Search projects (`query=SCRUM`)         |            **272** |          414 |                   972 |              80 |                     248 |                86 | Pass   |
| `P04` | Get project issue types                 |                516 |      **411** |                   743 |             281 |                     192 |               136 | Pass   |
| `P05` | Get create-field metadata (`Task`)      |            **506** |          613 |                 3,979 |           1,725 |                   1,007 |               501 | Pass   |
| `P06` | Get project versions                    |            **311** |          411 |                     2 |               2 |                       7 |                29 | Pass   |
| `P07` | Get project components                  |            **298** |          403 |                     2 |               2 |                       7 |                29 | Pass   |
| `P08` | JQL search (`limit=5`)                  |            **404** |          516 |                 3,595 |             415 |                     913 |               224 | Pass   |
| `P09` | Get project issues (`limit=5`)          |            **410** |          519 |                 3,595 |             331 |                     907 |               190 | Pass   |
| `P10` | Get single issue (`SCRUM-1`)            |              1,236 |      **415** |                   768 |             105 |                     198 |               150 | Pass   |
| `P11` | Get issue transitions (`SCRUM-1`)       |            **306** |          417 |                 1,205 |             191 |                     307 |               107 | Pass   |
| `P12` | Get issue watchers (`SCRUM-1`)          |            **306** |          411 |                   468 |              43 |                     123 |                68 | Pass   |
| `P13` | Get issue worklogs (`SCRUM-1`)          |            **306** |          515 |                    20 |              34 |                      11 |                76 | Pass   |
| `P14` | Search fields (`keyword=summary`)       |                415 |      **409** |                 3,302 |              75 |                     834 |                91 | Pass   |
| `P15` | Get issue link types                    |            **305** |          394 |                   750 |             434 |                     188 |               175 | Pass   |
| `P16` | Get Agile boards (`SCRUM`)              |            **352** |          408 |                    74 |              72 |                      25 |                85 | Pass   |
| `P17` | Get sprints from board `1`              |            **306** |          419 |                   244 |             150 |                      65 |                98 | Pass   |
| `P18` | Get sprint issues (`Sprint 0`)          |            **408** |          519 |                 1,831 |             164 |                     465 |               123 | Pass   |
| `P19` | Batch changelogs (`SCRUM-1`, `SCRUM-2`) |            **310** |          419 |                 3,048 |             106 |                     772 |               124 | Pass   |
| `P20` | Write lifecycle (5 separate calls)      |              9,164 |    **4,033** |                 5,580 |             196 |                   1,466 |               361 | Pass   |

**Takeaway from Part 1:**
Across the 19 single-read checks (`P01`–`P19`), `mcp-atlassian` had a lower median latency (**311 ms** vs **414 ms**) and lower total read time (**7,879 ms** vs **8,407 ms**). That `+103 ms` median gap reflects Node.js `--permission` process isolation in `jira-codemode-mcp`. Even on single reads, projecting fields inside `execute` cut total response bytes from **25,162 B** to **4,460 B** (**−82.3%**) and pure tool I/O tokens from **6,421** to **2,480** (**−61.4%**). On the 5-call write parity sequence (`P20`), Code Mode ran **56.0% faster** (`4,033 ms` vs `9,164 ms`) and returned **96.5% fewer bytes**.

---

## Part 2: Multi-Step and Full-Capability Workflows (`W01`–`W18`)

These 18 workflows chain reads, writes, metadata checks, and aggregations across Platform v3 and Agile APIs. Workflows `W01`–`W15` and `W18` run head-to-head on both servers. Workflows `W16` and `W17` cover Jira Cloud endpoints absent from `sooperset/mcp-atlassian`'s 63-tool catalog.

| ID        | Workflow                                            | MA Calls | CM Calls |      MA ms |      CM ms | MA I/O tok | CM I/O tok |  MA Input tok | CM Input tok |
| :-------- | :-------------------------------------------------- | -------: | -------: | ---------: | ---------: | ---------: | ---------: | ------------: | -----------: |
| `W01`     | Active sprint status dashboard                      |        3 |    **1** |  **1,063** |      1,211 |        540 |    **264** |        56,823 |    **1,687** |
| `W02`     | Project readiness audit                             |        5 |    **1** |      1,974 |    **581** |        569 |    **300** |        94,374 |    **1,723** |
| `W03`     | Issue deep-dive dossier                             |        5 |    **1** |      2,544 |    **617** |      1,027 |    **346** |        94,832 |    **1,769** |
| `W04`     | 4-issue triage (transitions, watchers, worklogs)    |       13 |    **1** |      4,500 |    **951** |      2,675 |    **364** |       246,568 |    **1,787** |
| `W05`     | Sprint-over-sprint comparison                       |        4 |    **1** |      1,302 |  **1,178** |        579 |    **306** |        75,623 |    **1,729** |
| `W06`     | Field and create-schema inspection                  |        4 |    **1** |      1,916 |    **618** |      3,110 |    **284** |        78,154 |    **1,707** |
| `W07`     | Changelog velocity report                           |        2 |    **1** |    **625** |        801 |      2,085 |    **241** |        39,607 |    **1,664** |
| `W08`     | Project governance and dependency scan              |        4 |    **1** |      1,111 |    **552** |    **288** |        359 |        75,332 |    **1,782** |
| `W09`     | User workload and assignment audit                  |        3 |    **1** |      1,188 |    **553** |      1,139 |    **232** |        57,422 |    **1,655** |
| `W10`     | Issue CRUD + comment + transition + delete          |        5 |    **1** |      7,024 |  **3,141** |      1,462 |    **318** |        95,267 |    **1,741** |
| `W11`     | Issue + watcher + worklog + comment + edit + delete |        6 |    **1** |      4,119 |  **3,073** |        649 |    **409** |       113,215 |    **1,832** |
| `W12`     | Link pair + remote link + unlink + delete both      |        7 |    **1** |      6,296 |  **3,794** |      1,041 |    **427** |       132,368 |    **1,850** |
| `W13`     | Create + assign sprint + verify + backlog + delete  |        5 |    **1** |      3,534 |  **2,842** |        446 |    **283** |        94,251 |    **1,706** |
| `W14`     | Batch create 3 issues + JQL verify + delete all 3   |        5 |    **1** |      4,946 |  **2,731** |      1,654 |    **280** |        95,459 |    **1,703** |
| `W15`     | Version create + update + list + delete ¹           |        3 |    **1** |  **1,521** |      1,846 |    **170** |        204 |        56,453 |    **1,627** |
| `W16`     | Discovery (`search`) + global metadata bundle ²     |      N/A |    **2** |        N/A |        696 |        N/A |        216 |           N/A |        3,062 |
| `W17`     | JQL parse + JQL match + expression evaluate ³       |      N/A |    **1** |        N/A |        493 |        N/A |        232 |           N/A |        1,655 |
| `W18`     | Default `*all` search vs projected issue digest     |        1 |        1 |    **395** |        517 |      2,058 |    **146** |        20,819 |    **1,569** |
| **Total** | **16 shared workflows (`W01`–`W15`, `W18`)**        |   **75** |   **16** | **44,058** | **25,006** | **19,492** |  **4,763** | **1,426,567** |   **27,531** |

_Legend: `MA` = `sooperset/mcp-atlassian@3.4.17`; `CM` = `@jatkeshave/jira-codemode-mcp@0.2.2`._

### Capability Notes and Findings

1. **`W15` (Version delete gap):** `sooperset/mcp-atlassian@3.4.17` exposes `jira_create_version` and `jira_update_version`, but no version-delete tool. Cleanup deleted the temporary version via REST API outside timed calls.
2. **`W16` (Progressive discovery):** Includes an explicit `search` call followed by `execute` to fetch `/rest/api/3/status`, `/rest/api/3/priority`, and `/rest/api/3/resolution` in parallel. `sooperset/mcp-atlassian` exposes no matching tools.
3. **`W17` (Deprecated allowlist finding):** Jira Cloud returned HTTP `410` on `POST /rest/api/3/expression/eval` and now serves `POST /rest/api/3/expression/evaluate`. `W17` ran against `/expression/evaluate` in write-capable mode. Fixed in [#32](https://github.com/jatkeshave/jira-codemode-mcp/pull/32) (`v0.2.3`), which replaced `/rest/api/3/expression/eval` with `/rest/api/3/expression/evaluate` in `SAFE_READ_ONLY_POST_PATHS` and blocked removed endpoints before network I/O.
4. **Why `W08` and `W15` had slightly lower pure I/O tokens on `MA`:** When Jira returns small payloads (0 epics, 0 versions), the JavaScript source code inside Code Mode's `execute` request outweighs the tiny JSON response. Even on those two rows, Code Mode cut modeled agent input tokens by **97.6%** (`W08`) and **97.1%** (`W15`).

### Example: `W04` Multi-Issue Triage (13 Calls vs. 1 Call)

In `mcp-atlassian`, triaging 4 issues requires 1 `jira_search` call plus 3 sequential calls per issue (`jira_get_transitions`, `jira_get_issue_watchers`, `jira_get_worklog`): **13 tool calls, 4,500 ms, 10,368 B returned, and 246,568 modeled input tokens**.

In `jira-codemode-mcp`, the agent runs one `execute` script that fetches in parallel via `Promise.all()` and returns a compact array (**1 tool call, 951 ms, 466 B returned, and 1,787 modeled input tokens**):

```js
async () => {
  const s = await codemode.request({
    method: "POST",
    path: "/rest/api/3/search/jql",
    body: {
      jql: "project = SCRUM ORDER BY key ASC",
      fields: ["summary", "status"],
      maxResults: 10,
    },
  });
  return await Promise.all(
    (s.issues ?? []).map(async (i) => {
      const [t, w, wl] = await Promise.all([
        codemode.request({ method: "GET", path: "/rest/api/3/issue/" + i.key + "/transitions" }),
        codemode.request({ method: "GET", path: "/rest/api/3/issue/" + i.key + "/watchers" }),
        codemode.request({ method: "GET", path: "/rest/api/3/issue/" + i.key + "/worklog" }),
      ]);
      return {
        key: i.key,
        status: i.fields?.status?.name,
        transitions: (t.transitions ?? []).length,
        watchers: w.watchCount,
        worklogs: wl.total,
      };
    }),
  );
};
```

---

## How to Reproduce

1. **Prerequisites:** Node.js `>=22.0.0`, `pnpm` v12, `uvx` (for `sooperset/mcp-atlassian`), and a scratch Jira Cloud project.
2. **Build and check connectivity:**

   ```bash
   pnpm install && pnpm run build
   JIRA_BASE_URL="https://your-site.atlassian.net" \
   JIRA_EMAIL="you@example.com" \
   JIRA_API_TOKEN="your-api-token" \
   node dist/cli.js --doctor
   ```
3. **Measure `tools/list` sizes:**
   - Connect `@modelcontextprotocol/sdk` `StdioClientTransport` to `node dist/cli.js` and `uvx mcp-atlassian` (`READ_ONLY_MODE=true` and `false`).
   - Connect `StreamableHTTPClientTransport` to `https://mcp.atlassian.com/v2/mcp` with OAuth 2.1 or an org-approved scoped API token.
4. **Run parity and workflow scripts:** Execute the same read/write operations on warm `stdio` sessions, record `reqBytes`, `resBytes`, `latencyMs`, and `calls`, prefix any temporary writes with `[BENCH]`, and delete them in `finally` blocks.
