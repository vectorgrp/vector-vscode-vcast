# Introduction

This guide covers the installation, configuration, and usage examples for the VectorCAST MCP servers. These servers let coding agents (GitHub Copilot, Claude Code, OpenAI Codex, Goose, and other MCP-compatible clients) drive VectorCAST operations on your behalf: building environments, creating and running tests, generating reports, managing requirements traceability, and querying documentation.

# Servers at a Glance

| Server | Program (Linux / Windows) | Purpose | Tools |
|--------|--------------------------|---------|-------|
| **Base** | `vcast-mcp-server` / `.exe` | Core VectorCAST operations: environments, tests, coverage, reports, requirements gateway, Manage projects | ~40 |
| **Reqs2x** | `reqs2x-mcp-server` / `.exe` | Requirements-driven testing, traceability (ISO 26262, DO-178C) | 13 |
| **Docs** | `docs-mcp-server` / `.exe` | Search VectorCAST C++ User Guide documentation | 1 |

## Which Server Do I Need?

| Goal | Server(s) |
|------|-----------|
| Build environments, run tests, get coverage reports | Base |
| Capture a real project build and turn it into a VectorCAST environment | Base |
| Increase structural code coverage for specific functions | Base + Reqs2x |
| Generate requirements from source code | Base + Reqs2x |
| Create tests that trace back to requirements (safety standards) | Base + Reqs2x |
| Generate a traceability matrix | Reqs2x |
| Sync requirements/results with an external tool (Codebeamer, Polarion, Jama, DOORS) | Base |
| Build and run a VectorCAST/Manage (.vcm) multi-environment project | Base |
| Ask questions about VectorCAST features or options | Docs |
| Full workflow: requirements, tests, and documentation lookup | All three |

# Getting Started

## Key Terms

If you are new to MCP (Model Context Protocol), here is a quick glossary of terms used throughout this guide:

| Term | What it means |
|------|---------------|
| **MCP server** | A program that exposes tools an AI assistant can call. The three VectorCAST MCP servers are these programs. |
| **MCP host** (or **MCP client**) | The application that connects to MCP servers and lets an AI use their tools. Common hosts are **VSCode with GitHub Copilot**, **Claude Code**, and **Codex**. |
| **MCP prompt** | A pre-defined template registered by an MCP server that structures how the AI begins a task. In VSCode, prompts appear as selectable options in the Copilot chat. Support varies by host — current **Claude Code** and **Codex** versions do not surface them (see [Triggering the planning workflow](#triggering-the-planning-workflow)). |
| **MCP sampling** | A protocol feature where an MCP server can call back into the host's AI model to perform inference (e.g., analyzing code). Not all hosts support this. See [MCP Sampling Requirement](#mcp-sampling-requirement). |
| **stdio transport** | The communication method between the host and the server. The servers run as local processes and communicate via standard input/output. This is configured automatically via `mcp.json`; no network setup needed. |

## Privacy and Data Handling

The MCP servers run entirely on your local machine as stdio processes. **No data is sent to Vector Informatik or any external service.** There is no telemetry, no usage tracking, and no network requests made by the servers themselves. All communication stays between the MCP host (e.g., VSCode) and the server process via standard input/output.

Note that the MCP host's own AI model (e.g., GitHub Copilot) may send data to its cloud provider as part of normal operation. This is outside the scope of the VectorCAST MCP servers.

## Read-only mode

Start a server with `--read-only`, or set `VCAST_MCP_READ_ONLY=1`, and the server process writes nothing outside the system temp folder, except where listed below. A change to your files then comes as a command in a tool's answer. The AI runs it in its shell, where your MCP host shows it and can ask you first. The files such a command copies are kept in the server's temp folder until the server stops. Every tool is marked as one that only reads (`readOnlyHint`), for hosts and registries that use the mark. All three servers take the switch; without it they behave as described in the rest of this guide.

What else changes:

- The base server refuses to start with the `vcastqt` backend, which runs commands inside the GUI, where your host cannot see them.
- The base server does not check a system-test selection against the Manage project, because reading the test states writes the project's databases. A selection that matches no test makes `manage` rerun every test.
- The reqs2x tools that read an environment's code refuse an Ada environment, because reading it runs `clicast tools basis_path`, which builds an instrumented harness in the environment. `read_requirements` and the guidance tools still take one.
- When the base server asks whether a program is your compiler, it keeps your answer in its temp folder until it stops; an answer kept in `vcshell.mcp.decisions.json` beside the database is still read. To be asked again, delete the entry from each file the result names.
- The docs server caches its search index in the system temp folder instead of `~/.cache`, so the index is built again after the system clears that folder.

An environment built by an older VectorCAST version is still upgraded the first time a tool reads it, in read-only mode too.

## stdio Transport Considerations

Because the servers communicate with the MCP host exclusively through stdin/stdout, any stray output written to stdout by other processes or libraries can corrupt the MCP protocol and cause the server to malfunction or disconnect. Keep the following in mind:

- Avoid running the server binaries in an environment where other tools write to the same stdout stream.
- If you experience unexpected server disconnects, check for third-party libraries or shell configurations (e.g., `.bashrc` printing messages) that may produce stdout output during server startup.
- Server log messages use stderr, not stdout, so they do not interfere with the protocol.

## Prerequisites

- **VectorCAST 2027 or later** with a valid license (if Vector sent you a demo release of the servers, see [Demo Release Bundle](#demo-release-bundle)). The `clicast` and `vpython` commands must be available on your system `PATH`. Typically this means adding your VectorCAST installation directory (e.g., `/opt/vectorcast` or `C:\VectorCAST`) to `PATH`.
- **VSCode 1.102 or higher** (or any other MCP-compatible host).
- For the **Docs server**: the `VECTORCAST_DIR` environment variable must point to your VectorCAST installation directory.
- For the **Reqs2x server**: your MCP host must support **MCP sampling** for certain AI-powered tools (see [MCP Sampling Requirement](#mcp-sampling-requirement)).

## Where the Servers Are

VectorCAST ships the three servers in its installation directory, next to `clicast`:

| Platform | Files |
|----------|-------|
| **Linux** | `vcast-mcp-server`, `reqs2x-mcp-server`, `docs-mcp-server` |
| **Windows** | `vcast-mcp-server.exe`, `reqs2x-mcp-server.exe`, `docs-mcp-server.exe` |

The configuration examples in this guide write that directory as `{VECTORCAST_DIR}`. Replace it with the path of your VectorCAST installation (e.g., `/opt/vectorcast` or `C:\VectorCAST`). No Python installation or virtual environment is required.

### Demo Release Bundle

Vector may also send you a demo release of the servers as a separate bundle. The bundle holds the same three programs under the same names, in `mcp-servers-linux.zip` and `mcp-servers-windows.zip`:

1. Unzip the bundle for your platform into a directory of your choice (e.g., `/opt/vcast-mcp` or `C:\tools\vcast-mcp`). On Linux, make sure the files are executable (`chmod +x *-mcp-server`).
2. In every configuration example, replace `{VECTORCAST_DIR}` **in the server's command** with that directory.
3. Keep `VECTORCAST_DIR`, `PATH` and every other setting pointing at your VectorCAST installation: the servers still drive `clicast` from there, and the Docs server still reads its documentation.

> **Note:** Earlier demo releases named the programs `vcast-mcp-server-linux` / `vcast-mcp-server-windows.exe` (and likewise for `reqs2x` and `docs`). If your configuration still uses those names, update the paths when you switch to a newer bundle or to the servers in VectorCAST.

## Configuring VSCode (GitHub Copilot)

Create a file `.vscode/mcp.json` in your workspace. Below is a complete configuration for **all three servers**. Remove any servers you do not need.

**Linux:**

```jsonc
// .vscode/mcp.json
{
    "servers": {
        "vcast-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}/vcast-mcp-server"
        },
        "vcast-reqs2x-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}/reqs2x-mcp-server"
        },
        "vcast-docs-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}/docs-mcp-server",
            "env": {
                "VECTORCAST_DIR": "{VECTORCAST_DIR}"
            }
        }
    }
}
```

**Windows:**

```jsonc
// .vscode/mcp.json
{
    "servers": {
        "vcast-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}\\vcast-mcp-server.exe"
        },
        "vcast-reqs2x-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}\\reqs2x-mcp-server.exe"
        },
        "vcast-docs-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}\\docs-mcp-server.exe",
            "env": {
                "VECTORCAST_DIR": "{VECTORCAST_DIR}"
            }
        }
    }
}
```

> **Note:** Replace `{VECTORCAST_DIR}` with your VectorCAST installation directory (see [Where the Servers Are](#where-the-servers-are)). On Windows, use `\\` as the path separator in JSON.

> **Timeouts:** VS Code does not currently expose a configurable MCP timeout — there is no timeout field in `mcp.json` and no corresponding setting. In practice it waits for a tool call to finish instead of aborting after a fixed interval, so long-running VectorCAST operations (environment builds, test runs, ATG, traceability matrices) are not cut short — there is nothing to raise here. This differs from Codex, whose short default timeouts **must** be increased (see [Configuring Codex (VS Code)](#configuring-codex-vs-code)).

### Recommended VSCode Settings

Add the following to your workspace `settings.json`:

```jsonc
{
    // Allow Copilot to access all MCP servers without per-tool prompts
    "chat.mcp.access": "all",
    // Optional: auto-approve tool calls (use with caution)
    "chat.tools.global.autoApprove": true
}
```

### Recommended Built-in Tools Configuration

For VectorCAST MCP workflows, keep the enabled built-in VSCode tools to a minimum. Too many general-purpose tools can be counterproductive, as the AI may explore the codebase broadly instead of using the specialized MCP tools. The following recommendations apply:

| Tool category | Priority | Why |
|---------------|----------|-----|
| **Run commands in terminal / get terminal output** | Mandatory | The clicast backend returns shell commands that must be executed. The AI needs terminal access. |
| **Launch sub-agents** | Strongly recommended | Enables the AI to delegate subtasks for better context efficiency. |
| **Create and edit files and directories** | Mandatory | The AI creates `.tst` files, reports, and other artifacts (and `SOLUTION_PLAN.md` when `VCAST_MCP_SOLUTION_PLAN` is set). |
| **Read file contents** | Optional | The AI is instructed to avoid reading full files and can mostly operate through the MCP tools. Useful when troubleshooting. |
| **File search, text search, diffs** | Optional | Not needed for standard workflows, but very useful for complex tasks (e.g., integration tests) where the AI needs to fill context gaps that the MCP tools alone cannot cover. |

> **Guideline:** Start with the mandatory tools only. Enable the optional ones when you encounter complex tasks where the AI needs to explore your codebase to fill in context gaps.

### Using the vcastqt Backend

By default the Base server uses the **clicast** backend, which generates shell commands for the AI assistant to execute. If you prefer the AI to operate the VectorCAST GUI directly, set the `VCAST_MCP_BACKEND` environment variable:

```jsonc
"vcast-mcp-server": {
    "type": "stdio",
    "command": "{VECTORCAST_DIR}/vcast-mcp-server",
    "env": {
        "VCAST_MCP_BACKEND": "vcastqt"
    }
}
```

The server communicates with it via TCP socket. This requires a running `vcastqt` instance.
However, using the GUI through the MCP server requires a special release of VectorCAST. **Please contact Vector support if you want to evaluate such setup.**

### On-disk plan file (`SOLUTION_PLAN.md`)

The Base server can make the AI keep its plan as a todo list in a `SOLUTION_PLAN.md` file in the workspace, print it when created and on every change, and update it before each step. The file gives a model without its own task tracking a persistent place to hold the plan, so it does not lose its position across a long sequence of tool calls. Current coding agents ship their own plan/TODO facility, so this is **off by default**: `get_vectorcast_guidance` tells the AI to track its plan with the harness's own facility (or in its reply) instead. The planning workflow itself is unchanged; only the file bookkeeping is optional.

If your model or host has no such facility, or you want the plan on disk for review, set `VCAST_MCP_SOLUTION_PLAN` on the Base server (accepted values: `1`, `true`, `yes`, `on`, any case):

```jsonc
"vcast-mcp-server": {
    "type": "stdio",
    "command": "{VECTORCAST_DIR}/vcast-mcp-server",
    "env": {
        "VCAST_MCP_SOLUTION_PLAN": "1"
    }
}
```

## Configuring Claude Code

[Claude Code](https://code.claude.com/docs/en/mcp) is Anthropic's CLI coding agent and a fully MCP-compatible host. It connects to the same VectorCAST MCP servers; only the configuration mechanism differs from VSCode.

Two key differences from the VSCode setup:

- Claude Code reads project-scoped servers from a `.mcp.json` file in your **project root** (not `.vscode/mcp.json`), and the top-level key is **`mcpServers`** (not `servers`).
- Claude Code's stdio config has **no `cwd` field**. Use an **absolute path** to each server in `command`, as in the VSCode examples above. (The servers do not depend on a particular working directory.)

You can configure the servers either by writing `.mcp.json` directly or with the `claude mcp add` CLI.

### Option A: Write `.mcp.json`

Create a file named `.mcp.json` in the root of your project. Below is a complete configuration for **all three servers**. Remove any servers you do not need.

**Linux:**

```jsonc
// .mcp.json  (project root)
{
    "mcpServers": {
        "vcast-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}/vcast-mcp-server",
            "args": []
        },
        "vcast-reqs2x-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}/reqs2x-mcp-server",
            "args": []
        },
        "vcast-docs-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}/docs-mcp-server",
            "args": [],
            "env": {
                "VECTORCAST_DIR": "{VECTORCAST_DIR}"
            }
        }
    }
}
```

**Windows:**

```jsonc
// .mcp.json  (project root)
{
    "mcpServers": {
        "vcast-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}\\vcast-mcp-server.exe",
            "args": []
        },
        "vcast-reqs2x-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}\\reqs2x-mcp-server.exe",
            "args": []
        },
        "vcast-docs-mcp-server": {
            "type": "stdio",
            "command": "{VECTORCAST_DIR}\\docs-mcp-server.exe",
            "args": [],
            "env": {
                "VECTORCAST_DIR": "{VECTORCAST_DIR}"
            }
        }
    }
}
```

> **Note:** Replace `{VECTORCAST_DIR}` with your VectorCAST installation directory. On Windows, use `\\` as the path separator in JSON.

### Option B: Use the `claude mcp add` CLI

From your project directory, run one command per server. The `--scope project` flag writes the entries into a `.mcp.json` you can check into version control; everything after `--` is passed verbatim to the server as its command and arguments.

**Linux:**

```bash
# Base server
claude mcp add --scope project vcast-mcp-server \
    -- {VECTORCAST_DIR}/vcast-mcp-server

# Reqs2x server
claude mcp add --scope project vcast-reqs2x-mcp-server \
    -- {VECTORCAST_DIR}/reqs2x-mcp-server

# Docs server (set VECTORCAST_DIR via --env)
claude mcp add --scope project \
    --env VECTORCAST_DIR={VECTORCAST_DIR} \
    vcast-docs-mcp-server \
    -- {VECTORCAST_DIR}/docs-mcp-server
```

On Windows, substitute the `.exe` paths (e.g. `C:\VectorCAST\vcast-mcp-server.exe`). Pass additional environment variables (such as `VCAST_MCP_BACKEND=vcastqt`) by repeating `--env KEY=value`.

> **Configuration scopes.** `--scope project` stores the server in `.mcp.json` in the project root and is the right choice for sharing with a team. `--scope local` (the default) keeps it private to you for the current project, and `--scope user` makes it available across all of your projects. See [Environment Variables](#environment-variables) for the full list of variables each server accepts.

### Timeouts

Claude Code's MCP timeout defaults differ from Codex's, so what you configure here is different:

- **Tool execution** has effectively no limit by default, so long-running VectorCAST operations (environment builds, test runs, ATG, traceability matrices) are not cut off. You normally do **not** need to extend it. The per-server `timeout` field in `.mcp.json` (milliseconds) only ever *lowers* this into a hard ceiling — set it only if you deliberately want to cap a server, and never below your slowest operation.
- **Server startup** defaults to 30 seconds. The Docs server builds a search index on first startup (and after a VectorCAST version change), which can exceed that. Raise it with the `MCP_TIMEOUT` environment variable (milliseconds).

`MCP_TIMEOUT` is read by the Claude Code client, not by the server, so it must be set in Claude Code's own environment — putting it in a server's `env` block in `.mcp.json` has **no effect**. Set it in your `settings.json` `env` object (or export it in your shell before launching `claude`):

```jsonc
{
    "env": {
        // 120 s server-startup timeout - generous enough for the Docs index build
        "MCP_TIMEOUT": "120000"
    }
}
```

> **Tip:** If you see truncated output, raise it in the same `env` block (e.g. `"MAX_MCP_OUTPUT_TOKENS": "50000"`).

### Trusting a project-scoped server

A server defined in a project `.mcp.json` is **not trusted automatically** — on first use Claude Code lists it as `Pending approval` and it stays disconnected (no tools, no prompts) until you approve it. Approve it by running `claude` interactively and accepting the prompt, or pre-approve all project servers by adding to your project `settings.json`:

```jsonc
{
    "enableAllProjectMcpServers": true
}
```

Run `claude mcp list` to confirm each server shows `Connected` rather than `Pending approval`. (Servers added with `--scope local` or `--scope user`, or written directly to `~/.claude.json`, do not need this step.)

### Approving the MCP tools

By default Claude Code asks for confirmation before each MCP tool call. To pre-approve the VectorCAST tools and avoid repeated prompts, add allow rules to your Claude Code `settings.json` (`.claude/settings.json` in the project, or `~/.claude/settings.json` for all projects):

```jsonc
{
    "permissions": {
        "allow": [
            "mcp__vcast-mcp-server",
            "mcp__vcast-reqs2x-mcp-server",
            "mcp__vcast-docs-mcp-server"
        ]
    }
}
```

A rule of the form `mcp__<server-name>` approves **every** tool from that server; to approve a single tool instead, use `mcp__<server-name>__<tool-name>` (e.g. `mcp__vcast-mcp-server__execute_tests`). The Base server's clicast backend also returns shell commands that the agent runs in the terminal. Claude Code's `Bash` tool, on Windows also its `PowerShell` tool, and its file-editing tools are available by default, so no extra configuration is needed for those.

### Making the tools discoverable (`alwaysLoad`)

Recent Claude Code versions (verified on 2.1.x) **defer** MCP tools behind a `ToolSearch` step by default — a client-side behaviour, not something the server controls: a server's tools are not in the model's tool list at startup, and the agent must search to find them before it can call them. Capable models usually do; weaker/cheaper models often do not, and fall back to driving `clicast` in the shell instead of using the tools.

To load a server's tools upfront, add `"alwaysLoad": true` to its entry in `.mcp.json`:

```jsonc
"vcast-mcp-server": {
    "type": "stdio",
    "command": "{VECTORCAST_DIR}/vcast-mcp-server",
    "args": [],
    "alwaysLoad": true
}
```

Alternatively, set `ENABLE_TOOL_SEARCH=false` in Claude Code's own `env` (as with `MCP_TIMEOUT` above) to load every server's tools upfront.

### Triggering the planning workflow

The Base server enforces its planning workflow through a dedicated MCP prompt, `vectorcast_planning_guidance` (it makes the agent call `get_vectorcast_guidance` and `local_environment_context` before acting — see [How the server guides the AI](#base-vectorcast-mcp-server)). Some MCP hosts expose server prompts as slash commands of the form `/mcp__<server-name>__<prompt-name>`.

> **Note:** **Current Claude Code versions (verified on 2.1.x) do not surface MCP server prompts as slash commands** — even with the server connected and its tools working, `/mcp__vcast-mcp-server__vectorcast_planning_guidance` reports `Unknown command`. Do not rely on the prompt command in Claude Code. Use one of the alternatives below instead, which produce the same planning behavior.

- **Just ask naturally.** The Base server's tools are described so the agent calls `get_vectorcast_guidance` (and then `local_environment_context`) before anything else. A request such as *"Build the environment from `MyProject.env` and run all tests"* normally triggers that ordering on its own.
- **Add a project instruction (recommended for consistency).** Put a line in your project's `CLAUDE.md` (or `.claude/CLAUDE.md`) so Claude always starts from the guidance, for example:

  > Before using any VectorCAST MCP tool, always call `get_vectorcast_guidance` first, then `local_environment_context`, and follow the planning workflow those tools describe.

This is the same fallback recommended for any MCP host that does not support prompts (see the note under [Base VectorCAST MCP Server](#base-vectorcast-mcp-server)).

### MCP sampling and Claude Code

> **Important:** Claude Code does **not** currently support the MCP sampling protocol. The three Reqs2x tools that rely on model inference (`decompose_requirements`, `trace_requirements_to_code`, `generate_traceability_matrix`) therefore cannot call back into Claude Code's own model. For the best experience with those tools, configure a server-side LLM provider via the `VCAST_REQS2X_<PROVIDER>_*` environment variables; otherwise the tools return a manual recipe that the agent completes itself (less efficient than the tuned pipeline). All other Reqs2x tools, and the entire Base and Docs servers, work normally. See [MCP Sampling Requirement](#mcp-sampling-requirement) for details.

## Configuring Codex (VS Code)

[Codex](https://developers.openai.com/codex) is OpenAI's coding agent and an MCP-compatible host. In VS Code it is configured through a **TOML** file rather than JSON.

Create a file `.codex/config.toml` in your project (or add the `[mcp_servers.*]` sections to your existing Codex `config.toml`). Below is a complete configuration for **all three servers**; remove any you do not need.

**Linux:**

```toml
# .codex/config.toml

[mcp_servers.vcast-mcp-server]
command = "{VECTORCAST_DIR}/vcast-mcp-server"
env = { VECTORCAST_DIR = "{VECTORCAST_DIR}" }
enabled = true
required = true
startup_timeout_sec = 120
tool_timeout_sec = 120

[mcp_servers.vcast-reqs2x-mcp-server]
command = "{VECTORCAST_DIR}/reqs2x-mcp-server"
env = { VECTORCAST_DIR = "{VECTORCAST_DIR}" }
enabled = true
required = true
startup_timeout_sec = 120
tool_timeout_sec = 120

[mcp_servers.vcast-docs-mcp-server]
command = "{VECTORCAST_DIR}/docs-mcp-server"
env = { VECTORCAST_DIR = "{VECTORCAST_DIR}" }
enabled = true
required = true
startup_timeout_sec = 120
tool_timeout_sec = 120
```

Replace `{VECTORCAST_DIR}` with your VectorCAST installation directory. On Windows, point `command` at the `.exe` files (e.g. `C:\\VectorCAST\\vcast-mcp-server.exe`). Each `[mcp_servers.<name>]` header names the server; use whatever identifiers you like, but keep them consistent if you reference them elsewhere.

> **Set `VECTORCAST_DIR` explicitly.** Codex does **not** reliably inherit environment variables from your shell, so set `VECTORCAST_DIR` in the `env` table of each server entry. It is strictly required by the Docs server; setting it on the Base and Reqs2x entries as well is harmless and keeps the configuration uniform.

### Timeouts (important)

VectorCAST operations are frequently slow, and Codex's **default MCP timeouts are too short** for them — leave them at the defaults and you will see servers marked as failed or tool calls aborted mid-operation. Set both timeouts explicitly on every server entry:

| Setting | What it bounds | Why it matters for VectorCAST |
|---------|----------------|-------------------------------|
| `startup_timeout_sec` | How long Codex waits for the server to start and complete the MCP handshake | The **Docs** server builds a search index on first startup (or after a VectorCAST version change), which can take a while. A short startup timeout drops the server before it is ready. |
| `tool_timeout_sec` | How long Codex waits for a single tool call to return | Building environments, running tests, ATG, and the AI-powered Reqs2x tools (`decompose_requirements`, `trace_requirements_to_code`, `generate_traceability_matrix`) routinely run longer than the default. A short tool timeout aborts the call before it finishes. |

`120` seconds (as shown above) is a sensible starting point. For large environments, full-project Manage runs, or traceability matrices over many requirements, raise both further (e.g. `300` or more). If you see a server fail to connect on startup, or tool calls that abort after a fixed interval, increasing these values is the first thing to try.

### Prompting in Codex

Like Claude Code, **Codex does not support MCP prompts**, so the Base server's `vectorcast_planning_guidance` prompt is not available as a command. Use the same fallback described in [Triggering the planning workflow](#triggering-the-planning-workflow): either tell the agent to "call the critical guidance tool" (`get_vectorcast_guidance`) before stating your request, or encode that instruction in a project-level rule. (We do not yet distribute ready-made Skill files for this, pending some legal clarifications, but plan to in the future.)

The rest of this guide — the reference workflows, tool reference, and troubleshooting — applies to Codex as well.

## Environment Variables

| Variable | Server | Required | Description |
|----------|--------|----------|-------------|
| `VCAST_MCP_BACKEND` | Base | No | Execution backend: `clicast` (default) or `vcastqt` |
| `VCAST_MCP_READ_ONLY` | All | No | Set to `1`/`true`/`yes`/`on` for [read-only mode](#read-only-mode), the same as `--read-only`. A value that is not a boolean counts as set |
| `VCAST_MCP_SOLUTION_PLAN` | Base | No | Set to `1`/`true`/`yes`/`on` to make the AI keep and print its plan in a `SOLUTION_PLAN.md` file in the workspace (recommended for models without their own planning tool). Off by default; see [On-disk plan file](#on-disk-plan-file-solution_planmd) |
| `VCAST_MCP_EMIT_VCSHELL_WRITES` | Base | No | Set to `1`/`true`/`yes`/`on` to have `vcshell_database` return the exact command for the five actions that write a database (`import_commands`, `set_aliases`, `rebase`, `set_path_type`, `search_replace`) instead of running them in the server, which it does by default. A value that is not a boolean counts as set |
| `VCAST_MCP_DISABLE_VCSHELL_WRITES` | Base | No | Set to `1`/`true`/`yes`/`on` to refuse those five actions; wins over `VCAST_MCP_EMIT_VCSHELL_WRITES`. A value that is not a boolean counts as set. `record` returns a command either way, and `vcdb_query` reads always run in the server |
| `VCAST_CREDENTIALS_FILE` | Base | No | Default path to the RGW credentials JSON used by `requirements_gateway` import/export when `credentials_file` is not passed |
| `VECTORCAST_DIR` | Docs | Yes, unless `VCAST_DOCS_RELEASE_DIR` is set | Path to VectorCAST installation directory |
| `VCAST_DOCS_RELEASE_DIR` | Docs | No | Path to a VectorCAST installation directory whose documentation is searched instead of the one in `VECTORCAST_DIR` |
| `SKIP_ENV_CHECK` | Docs | No | Set to `1` or `true` to skip VECTORCAST_DIR validation |
| `VCAST_REQS2X_<PROVIDER>_*` | Reqs2x | No | Optional server-side LLM provider (e.g. `VCAST_REQS2X_OPENAI_API_KEY`, `VCAST_REQS2X_OPENAI_MODEL_NAME`) used as a fallback when the host does not support MCP sampling |

## Verifying Your Setup

**VSCode (GitHub Copilot):** After creating your `mcp.json`, reload VSCode (or restart it). Configured MCP servers appear in the MCP section of the Copilot chat panel. Each server should show a green indicator when running. If a server fails to start, check the **Output** panel (select the server's channel) for error messages.

**Claude Code:** Run `claude mcp list` to see the configured servers and their connection status, or `claude mcp get <server-name>` for details on a single server. Inside a session, the `/mcp` command shows live connection status and lets you reconnect.

Common issues across hosts are incorrect server paths, missing execute permissions on Linux (demo release bundle), `clicast` not being on `PATH`, or (in Codex) timeouts set too low — see [Configuring Codex (VS Code)](#configuring-codex-vs-code).

## Your First Interaction

Once the servers are running, open your agent chat (**GitHub Copilot Chat** in Agent mode, or a **Claude Code** session) and try a simple request. For example:

> "What VectorCAST environments are in my workspace?"

The AI should call `get_vectorcast_guidance` and then `local_environment_context` from the Base server and list any `.env` scripts or built environments it finds. If this works, your setup is complete.

For more structured interactions, invoke the `vectorcast_planning_guidance` prompt if your MCP host supports prompts. This ensures the AI follows the full planning workflow (guidance, context gathering, plan creation) before taking any actions. Claude Code does not currently expose MCP prompts as slash commands — see [Triggering the planning workflow](#triggering-the-planning-workflow) for the equivalent approach there.

# The MCP Servers

## Base VectorCAST MCP Server

The Base server is the core of the system. It covers the full VectorCAST lifecycle: building environments, creating and importing test scripts, executing tests, collecting coverage data, and generating reports.

**Backend modes.** The server supports two execution backends, selected via the `VCAST_MCP_BACKEND` environment variable:

| Mode | How it works | When to use |
|------|-------------|-------------|
| **clicast** (default) | The server generates shell commands. The AI assistant executes them in a terminal and interprets the output. | When you want the AI to work through `clicast` CLI commands. The AI needs terminal access. |
| **vcastqt** | The server sends commands directly to a running VectorCAST GUI via TCP. Operations happen immediately in the GUI. | When you have `vcastqt` running and want real-time GUI interaction. |

> **Important (clicast backend):** Tools in this mode return *commands*, not results. The AI assistant must run the returned commands in a terminal. If you see the AI generating commands but nothing happens, ensure it has terminal/shell access.

**How the server guides the AI.** The Base server ships with a structured workflow encoded in its tools and a dedicated MCP prompt (`vectorcast_planning_guidance`). When this prompt is used, the AI is required to call `get_vectorcast_guidance` first (which returns planning constraints and ordering rules), outline its plan, and call `local_environment_context` to discover existing environments, all before performing any actual operations. The plan is tracked with the agent's own planning facility by default; set `VCAST_MCP_SOLUTION_PLAN=1` to have it written to a `SOLUTION_PLAN.md` file in the workspace instead (see [On-disk plan file](#on-disk-plan-file-solution_planmd)).

> **Important:** This automatic enforcement only works if the AI's interaction is initiated through the `vectorcast_planning_guidance` prompt. If your MCP client does not support prompts, or you prefer a different entry point, you must add custom instructions that tell the AI to call `get_vectorcast_guidance` before using any other Base server tool.

**Tools by category:**

| Category | Tools and description |
|:-----------------|:------------------------------------------------------|
| **Guidance and Context** | `get_vectorcast_guidance`, `vectorcast_terminology_and_fundamentals`, `get_testcases_syntax`, `local_environment_context` — planning instructions, terminology, `.tst` syntax, workspace scanning. |
| **Environment Management** | `environment_builder`, `environment_builder_guidance` — create environments from source files, build, diagnose build failures, rebuild, export/delete, and pick a compiler (C/C++ or Ada), via a single `action`-based tool; guidance covers the `.env` (ENVIRO.*) reference and the from-scratch workflow. |
| **Build capture (vcshell)** *(clicast only, C/C++)* | `vcshell_guidance`, `vcshell_database`, `vcdb_query`: record a real C/C++ project build into a vcshell database or import a `compile_commands.json`, read back the include paths, defines and compile options it captured. |
| **Test Scripts and Validation** | `import_test_script`, `export_test_script`, `test_script_template`, `validate_tst_file`, `test_actuals_to_expected`, `test_delete` — import, export, validate, and template `.tst` files; promote actuals to expected; delete test cases. |
| **Test Execution** | `execute_tests` — run tests at any scope (environment, unit, subprogram, or individual test). |
| **Test Case Management** *(vcastqt only)* | `insert_test_case`, `rename_test_case`, `set_input_value`, `set_expected_value` — create, rename test cases; set input/expected values interactively. |
| **Coverage** | `toggle_coverage`, `set_coverage_type`, `covered_by_analysis` *(clicast only)* — enable/disable monitoring; set type (Statement, Branch, MC/DC, etc.); import Covered By Analysis marks from a `.cba` file. |
| **Cover Environments** *(clicast only)* | `cover_environment` — measure coverage of a whole C/C++ application (system testing): create a Cover environment, add sources, instrument, add the results of each run, report, and import Covered By Analysis marks. |
| **Probe Points** *(clicast only)* | `probe_points` — have VectorCAST add C/C++ code at a source line of a unit-test or Cover environment, to print values while tests or the application run, to check them with asserts in unit tests, or to give each test case of one program run its own coverage result. You do not edit the source for it. |
| **Reports** | `reports_custom` *(clicast)*, `view_report` *(vcastqt)*, `save_report` *(vcastqt)* — generate execution results, coverage, metrics, management, and CBA reports. |
| **Configuration** | `set_vectorcast_option`, `get_vectorcast_options`, `set_report_format` — set VectorCAST options and report format. (Compiler selection moved to `environment_builder` action `set_compiler`.) |
| **Coded Tests** *(clicast only)* | `coded_tests`, `coded_tests_guidance` — enable, create, attach, and refresh C++ vunit coded tests; guidance covers the enable-before-build rule, assertions, and mocking. |
| **Automated Testing** | `automatic_test_generation`, `tools_regression_test` — ATG for code-coverage-driven test generation; CI/CD regression scripts. |
| **Requirements Gateway** *(clicast only)* | `requirements_gateway`, `requirements_gateway_guidance` — sync requirements and test results between an environment and an external tool (Codebeamer, Polarion, Jama, DOORS, CSV); guidance covers connector options and argument rules. |
| **Manage Projects** | `manage_project`, `manage_project_guidance` — create, configure, change, build, run, and report on a VectorCAST/Manage (.vcm) multi-environment project. |
| **vcastqt Session** *(vcastqt only)* | `open_environment`, `close_environment`, `set_working_directory`, `quit_vcastqt` — open/close environments, set working directory, exit GUI. |


> For full tool parameters, see [Tool Reference: Base Server](#base-server-tools).

## Reqs2x Interactive MCP Server

The Reqs2x server provides AI-powered requirements engineering and test generation, designed for safety-standard compliance (ISO 26262, DO-178C, and similar). It requires a **built VectorCAST environment**.

**Tools by category:**

| Category | Tools and description |
|:-----------------|:------------------------------------------------------|
| **Workflow Guidance** | `requirements_generation_guidance`, `test_generation_guidance`, `test_editing_guidance` — step-by-step instructions the AI follows automatically. Just state your goal. |
| **Requirements I/O** | `read_requirements`, `write_requirements` — read/write requirements in JSON, CSV, Excel, or RGW (VectorCAST Requirements Gateway for common requirements management tools) format. |
| **Requirements Engineering** | `decompose_requirements`, `trace_requirements_to_code` — break complex requirements into atomic ones; map requirements to implementing functions. |
| **Traceability** | `generate_traceability_matrix`, `find_untested_functions` — generate traceability matrices (Excel/CSV/JSON/RGW); find functions without test coverage. |
| **Code Analysis** | `get_testable_functions`, `build_code_context`, `get_statement_groups` — list testable functions; extract minimal code context; split functions into executable statement groups. |
| **Test Script Support** | `get_allowed_test_identifiers` — list the `.tst` identifiers a function's test cases may set or check (parameters, globals, stub slots, return values), each with the values it accepts and the index range it spans, plus notes on the entries that need special handling and the function's call tree with each callee's stubbing status. |

### Your requirements source is read-only

The Reqs2x tools treat the requirements you provide, whether a file or an RGW repository, as the source of truth. Every workflow except *Generate Requirements from Code* is not allowed to change requirements. *Generate Requirements from Code* workflow writes requirements to a **new** location. The MCP tool `write_requirements` enforces the flow rather than merely advising it:

- **An existing RGW can only be updated with traceability date per default.** 
- **Results of requirement decomposition are never automatically persisted as new requirements.** 
- **A repository connected to Codebeamer, Polarion, Jama or DOORS never has requirements added or changed here.** The refusal tells the AI what to do instead: add them in that tool and refresh with `requirements_gateway`, or write only traceability. Turning such a repository into a locally maintained one is a reconfiguration you perform in VectorCAST, not something a requirements write may do.
- **A locally maintained source never gains or changes a requirement on the AI's initiative.** For a CSV-backed repository or an existing json, csv or excel file, the tool works out which requirements the payload would add and which it would change (a different id, title or description), refuses, and lists them. The AI must put exactly that list to you. Only after you explicitly approve may it call again with `user_approved_keys` naming those keys; the write then merges them in and leaves every other requirement byte for byte as it was. This applies to sub-requirements too: a new `SWR-10.1` beside your `SWR-10` is added only when you named it. The refusal points out when a new key has the shape of a decomposition, so you can decide knowingly.

The server cannot stop a coding agent from editing files with its own tools. If your host supports permission rules, deny edits to the gateway's requirements file as well. For Claude Code, in `.claude/settings.json`:

```jsonc
{
    "permissions": {
        "deny": [
            "Edit(**/requirements_gateway/requirements.json)",
            "Write(**/requirements_gateway/requirements.json)",
            "Edit(**/requirements_gateway/settings.json)",
            "Write(**/requirements_gateway/settings.json)"
        ]
    }
}
```

### MCP Sampling Requirement

Three tools use AI model inference for their core operations. By default they use the **MCP sampling protocol** to call back into your MCP client's own LLM, so there is usually nothing to configure on the server side.

| Tool | What it uses model inference for |
|:---------------------------------|:-------------------------------------------------|
| `decompose_requirements` | Breaking complex requirements into atomic ones |
| `trace_requirements_to_code` | Inferring which function implements a requirement |
| `generate_traceability_matrix` | Tracing all requirements to code locations |

All other Reqs2x tools work without sampling. `build_code_context` may use a model as a rare fallback but works without one.

> **Host support varies.** VSCode with GitHub Copilot supports sampling. **Claude Code does not currently support MCP sampling**, so with Claude Code these three tools always take the fallback path described below.

> **If your MCP client does not support sampling**, these three tools no longer hard-fail. They fall back to a server-side LLM provider when one is configured via the `VCAST_REQS2X_<PROVIDER>_*` environment variables (e.g. `VCAST_REQS2X_OPENAI_API_KEY` + `VCAST_REQS2X_OPENAI_MODEL_NAME`, or `VCAST_REQS2X_ANTHROPIC_API_KEY`). If neither sampling nor a configured provider is available, the tools return a manual recipe so the calling model can complete the task itself (less efficient than the tuned pipeline). `generate_traceability_matrix` needs a model only for requirements that lack a unit or a function; a source that already carries both for every requirement is exported without one.

> For full tool parameters, see [Tool Reference: Reqs2x Server](#reqs2x-server-tools).

## VectorCAST Docs Server

The Docs server gives the AI searchable access to the official VectorCAST documentation. It exposes a single tool, `vectorcast_docs_query`, which the AI can call as many times as needed to gather the information required to answer your question.

**Indexed documents:**

- VectorCAST C++ User Guide
- VectorCAST Enterprise User Guide

Both are read from your local VectorCAST installation (`$VECTORCAST_DIR/docs/HTML/`). Set the `VECTORCAST_DIR` environment variable to point to your installation directory. On first startup (or after a VectorCAST version update), the server builds a search index, which may take a moment. The index is cached in `~/.cache/vcast_mcp/` and reused on subsequent startups.

Use this server whenever you need the AI to answer questions about VectorCAST features, options, or behaviors. It will search the official documentation rather than relying on its training data.

> For tool parameters, see [Tool Reference: Docs Server](#docs-server-tools).

# Reference Workflows

The following walkthroughs show examples of end-to-end usage of the MCP servers for common tasks.

## Workflow 1: Build an Environment and Run Tests (clicast)

> **Server:** Base  
> **Backend:** clicast

**Prerequisites:**

- A VectorCAST environment script (`.env` file) in your workspace
- The AI assistant has terminal access to execute commands

**Steps:**

1. **You ask:** "Build the environment from `MyProject.env` and run all tests."

2. **AI calls `get_vectorcast_guidance`**, loading planning instructions and constraints.

3. **AI calls `local_environment_context`** with your workspace directory, discovering existing environments, scripts, and configuration.

4. **AI outlines its plan**, listing the steps it will take (in its reply or its own task list, or in `SOLUTION_PLAN.md` if `VCAST_MCP_SOLUTION_PLAN` is set).

5. **AI calls `set_report_format`** with `TEXT` (or `HTML` depending on need), setting the report format *before* running tests.

6. **AI calls `set_coverage_type`** with the desired coverage (e.g., `STATEMENT+BRANCH`), configuring coverage *before* running tests.

7. **AI calls `environment_builder`** (action `build`) with the `.env` script path. The server returns a shell command, and the AI executes it in the terminal.

8. **AI calls `execute_tests`** for the built environment. Again, it receives a command and executes it.

9. **AI calls `reports_custom`** to generate the report, executes the returned command, then reads the output to summarize results for you.

**What you see:** The AI presents a plan, executes build and test commands in the terminal, and summarizes pass/fail results and coverage metrics.

## Workflow 2: Interactive Testing with the GUI (vcastqt)

> **Server:** Base  
> **Backend:** vcastqt

**Prerequisites:**

- `vcastqt` is running
- A VectorCAST environment (`.vce` file) exists

**Steps:**

1. **You ask:** "Open `TEST.vce` and create a test for the `Add_Dessert` function."

2. **AI calls `get_vectorcast_guidance`**, loading vcastqt-specific planning instructions.

3. **AI calls `open_environment`** with the `.vce` path. The environment opens in the GUI.

4. **AI calls `set_report_format("TEXT")`** and **`set_coverage_type("STATEMENT+BRANCH")`**, setting options *before* any test execution.

5. **AI calls `get_allowed_test_identifiers`** *(Reqs2x server)* for `Add_Dessert`, discovering valid parameter paths like `manager.Add_Dessert.dessert.name`, `manager.Add_Dessert.return`.

6. **AI calls `insert_test_case`** with unit, subprogram, and a descriptive name.

7. **AI calls `set_input_value`** and **`set_expected_value`** using the discovered parameter paths.

8. **AI calls `execute_tests`**. Tests run immediately in the GUI.

9. **AI calls `view_report("execution_results")`**. The report appears in the GUI and the AI reads and summarizes the results.

**What you see:** The test appears in the GUI, executes, and the results report is displayed, all without leaving vcastqt.

## Workflow 3: Generate Requirements from Code

> **Servers:** Base + Reqs2x  
> **Backend:** either

**Prerequisites:**

- A built VectorCAST environment
- MCP client with sampling support (for `build_code_context` and `decompose_requirements`)

**Steps:**

1. **You ask:** "Generate requirements from the source code in my environment."

2. **AI calls `requirements_generation_guidance`** *(Reqs2x server)*, receiving the step-by-step workflow.

3. **AI calls `get_testable_functions`** *(Reqs2x server)*, discovering all functions the environment can test.

4. **For each function, AI calls (in parallel):**
   - `build_code_context` *(Reqs2x server)* to extract the minimal relevant source code.
   - `get_statement_groups` *(Reqs2x server)* to split the function into execution paths via control flow analysis.

5. **AI generates one requirement per statement group.** Each requirement describes the expected behavior when a specific execution path is taken. Requirements are:
   - **Atomic**: one behavior per requirement
   - **Verifiable**: can be validated by a concrete test
   - **Code-independent**: describes *what*, not *how*
   - Normal-range only (no boundary/edge/robustness unless you ask)

6. **AI presents the requirements for your review.** You can edit, add, or remove requirements.

7. **AI calls `write_requirements`** to save to your preferred format (JSON, CSV, Excel, or RGW) at a **new** location. If you name a path that already holds requirements, the tool refuses and lists exactly which requirements would be added or changed; the AI must put that list to you, and only after you approve may it call again with `user_approved_keys` naming them. A repository connected to an external requirements tool is refused outright. For RGW, see [Register requirements before importing linked tests](#register-requirements-before-importing-linked-tests).

**Output:** A requirements file with traceability information (unit, function) already embedded.

## Workflow 4: Requirements-Driven Test Generation

> **Servers:** Base + Reqs2x  
> **Backend:** either

**Prerequisites:**

- A built VectorCAST environment
- A requirements source: either a VectorCAST Requirements Gateway (RGW), a requirements file (JSON, CSV, Excel), or a specific requirement you describe directly
- MCP client with sampling support (for `decompose_requirements`, `trace_requirements_to_code`)

**Steps:**

1. **You ask one of:**
   - "Generate tests from the requirements in `project_rgw/` for my environment." (RGW directory)
   - "Generate a test for this requirement: *The function shall return -1 when the input pointer is NULL.*"
   - "Generate tests for all requirements in my environment." 

2. **AI calls `test_generation_guidance`** *(Reqs2x server)*, receiving the requirements-driven workflow.

3. **AI loads the requirements:**
   - In case of ambiguous instructions, the AI will look for a requriements gateway and Excel sheets in your environment
   - If you pointed to a file or RGW directory, AI calls `read_requirements` *(Reqs2x server)* to load and summarize the requirement set.
   - If you stated a requirement directly, the AI uses it as-is.

4. **If traceability is missing**, AI calls `trace_requirements_to_code` *(Reqs2x server)* to map each requirement to its implementing function.

5. **AI calls `decompose_requirements`** *(Reqs2x server)* for each function's requirements, breaking complex requirements into atomic ones. Requirements that are already atomic are kept as-is. The decomposed requirements are test specifications: they stay in the conversation and are never written to your requirements source, to an RGW, or to a file of their own (`write_requirements` refuses them).

6. **For each function, AI calls:**
   - `build_code_context` *(Reqs2x server)* to understand the function's behavior.
   - `get_allowed_test_identifiers` *(Reqs2x server)* to get the `.tst` identifiers the function's tests may use, the values each accepts, and the notes that apply to this function (for example, which stub slots are inputs that must be checked with `TEST.EXPECTED` rather than set with `TEST.VALUE`).

7. **AI generates test cases in VectorCAST TST format.** Each test case:
   - Validates one atomic requirement
   - Links to its requirement via `TEST.REQUIREMENT_KEY`, always the **original** requirement's key; several test cases for one decomposed requirement share that key
   - Uses only listed identifiers, with a concrete index in place of each range variable, and follows the returned notes
   - Includes descriptive notes

   Example TST structure:
   ```text
   TEST.UNIT:manager
   TEST.SUBPROGRAM:Add_Dessert
   TEST.NEW
   TEST.NAME:req001_add_valid_dessert
   TEST.REQUIREMENT_KEY:REQ-Add_Dessert-001
   TEST.NOTES:
   Validates that adding a dessert with valid name and positive price
   succeeds and returns the correct index.
   TEST.END_NOTES:
   TEST.VALUE:manager.Add_Dessert.dessert.name:"Cake"
   TEST.VALUE:manager.Add_Dessert.dessert.price:5.99
   TEST.EXPECTED:manager.Add_Dessert.return:0
   TEST.END
   ```

8. **AI presents the test cases for your review.**

9. **You approve**, and the AI saves the `.tst` file.

**Output:** A `.tst` file with requirements-linked test cases ready to import into the environment.

### Register requirements before importing linked tests

A test linked to a requirement keeps that link only if the requirement is already in your
environment's requirements repository when the test is imported. If it is not, VectorCAST still
imports the test but drops the link, and reports
`(E) Requirement with Key '...' does not exist in the Repository`.

So when the AI generates tests from requirements, have it save the requirements to a Requirements
Gateway repository for your environment first. It then creates the repository and connects your
environment to it in one step, and tests imported afterwards keep their links.

If tests were already imported without their links, ask the AI to delete them and import the
original test script again. Re-importing an export of those tests does not bring the links back.

## Workflow 5: Edit Existing Test Scripts

> **Servers:** Base + Reqs2x  
> **Backend:** either

**Prerequisites:**

- An existing `.tst` file
- A built VectorCAST environment

**Steps:**

1. **You ask:** "Fix the failing tests in `my_tests.tst`" (or "add tests for requirement REQ-005").

2. **AI calls `test_editing_guidance`**, receiving the editing workflow.

3. **AI reads the `.tst` file** and presents a summary: test count, functions covered, requirement keys.

4. **AI calls `build_code_context`** and **`get_allowed_test_identifiers`** for affected functions. The AI checks the existing `TEST.VALUE` and `TEST.EXPECTED` lines against the returned list, index ranges and notes.

5. **If requirements are involved**, AI calls `read_requirements` to load the requirement set.

6. **AI makes the requested changes**: modifying values, adding/removing test cases, fixing stubs.

7. **AI presents the changes** for your review.

8. **You approve**, and the AI saves the updated `.tst` file.



## Workflow 6: Increase Structural Code Coverage

> **Servers:** Base + Reqs2x  
> **Backend:** either

This workflow is about generating unit tests purely to increase structural code coverage, not to validate functional requirements. Typical use cases:

- A function was modified or extended (e.g., new defensive checks, error handling paths) and you need tests that exercise the new paths
- Coverage reports show gaps in a specific subprogram and you need to reach a coverage target mandated by a standard
- Hard-to-reach branches (error handlers, edge-case guards, fallback logic) need to be exercised

**Prerequisites:**

- A built VectorCAST environment with coverage enabled


**Steps:**

1. **You ask:** "Increase branch coverage for `validate_input`, it was just extended with null-pointer checks." (or "Get `process_data` to 100% statement coverage.")

2. **AI calls `get_vectorcast_guidance`**, loading planning instructions (if using the `vectorcast_planning_guidance` prompt or custom instructions).

3. **AI calls `set_coverage_type`** (e.g., `STATEMENT+BRANCH`) and **`set_report_format("TEXT")`**, configuring coverage and report format before any test execution.

4. **AI runs existing tests and generates a coverage report** to establish a baseline, identifying which lines and branches are already covered and which are not.

5. **AI calls `get_statement_groups`** *(Reqs2x server)* for the target function. This splits the function into executable statement groups based on control flow. Each group represents a distinct execution path (e.g., "IF (ptr != NULL) ==> FALSE"). The AI compares these groups against the coverage report to identify uncovered paths.

6. **AI calls `build_code_context`** *(Reqs2x server)*, extracting the minimal relevant source code for the function, including type declarations and dependencies. This helps the AI understand what input values will drive execution through uncovered paths.

7. **AI calls `get_allowed_test_identifiers`** *(Reqs2x server)*, discovering valid parameter paths, globals, stubs, and return values for the function.

8. **AI generates test cases in `.tst` format**, one per uncovered execution path. Each test case is designed to force execution through a specific uncovered branch. For example, to cover a null-pointer guard:

   ```text
   TEST.UNIT:parser
   TEST.SUBPROGRAM:validate_input
   TEST.NEW
   TEST.NAME:cover_null_input_guard
   TEST.NOTES:
   Exercises the early-return path when input pointer is NULL.
   TEST.END_NOTES:
   TEST.VALUE:parser.validate_input.input:<<null>>
   TEST.EXPECTED:parser.validate_input.return:-1
   TEST.END
   ```

9. **AI validates the `.tst` file** with `validate_tst_file`, then imports and executes the tests.

10. **AI generates a new coverage report** and compares it to the baseline, summarizing the coverage improvement.

**What you see:** The AI identifies coverage gaps, generates targeted tests for uncovered paths, and reports the before/after coverage delta.

> **Note:** This workflow does not involve requirements. Unlike Workflow 4 (requirements-driven test generation), the goal here is purely structural coverage: exercising code paths, not validating behaviors against specifications.

**When to use Workflow 6 vs. `automatic_test_generation` (ATG):**

| | Workflow 6 (AI-driven) | ATG (`automatic_test_generation`) |
|---|---|---|
| **How it works** | The AI analyzes code structure, identifies uncovered paths, and crafts specific test cases | VectorCAST's built-in ATG engine generates tests automatically |
| **Control** | Full control: you can add custom instructions for the coding agents, possibly pointing to specific bits of functionality | Black-box: ATG decides the test cases |
| **Best for** | Targeted coverage of specific functions, defensive paths, or changed code, flexible task description  | Quick and efficient broad coverage sweep across an entire environment, unit or function |
| **Requires** | Base + Reqs2x servers (for `get_statement_groups`, `build_code_context`, `get_allowed_test_identifiers`) | Base server only |

> **Note:** The agent can also be instructed to use ATG for these tests. In general, generating unit tests with ATG is much faster than doing so with coding agents. On the other hand, coding agents enable more customization.

## Workflow 7: Fill MC/DC Coverage Gaps from a Coverage Report

> **Servers:** Base + Reqs2x  
> **Backend:** either

This workflow raises coverage for a stricter instrumentation type (typically **MC/DC**, required by DO-178C, EN-50128, or ISO 26262) by driving test design directly from the coverage report's pair analysis. 

Typical use cases:

- An environment is currently instrumented for `STATEMENT` or `STATEMENT+BRANCH` coverage, but a safety standard mandates MC/DC
- Existing tests satisfy MC/DC for most decisions but leave a handful of pairs unsatisfied
- You need explicit, auditable tests for each uncovered pair instead of a black-box ATG sweep

**Prerequisites:**

- A built VectorCAST environment with an existing test suite
- No MCP sampling support is required

**Steps:**

1. **You ask:** "Bring the MCDC coverage to 100 % by adding more tests"

2. **AI calls `get_vectorcast_guidance`**, loading planning instructions, and **`local_environment_context`** to discover the environment and its existing test file.

3. **AI calls `set_report_format("TEXT")`** and **`set_coverage_type("STATEMENT+MC/DC")`**. Changing the coverage type reinstruments the environment automatically.

4. **AI calls `execute_tests`** to run the existing suite against the newly instrumented environment.

5. **AI calls `reports_custom("coverage")`** and reads the resulting report. The MC/DC section lists every decision with its pair analysis — e.g., *"Decision #2 (line 23): Pb unsatisfied — need `Entree=LOBSTER`, `Salad!=GREEN`, `Beverage=WINE`"* — telling the AI exactly which inputs each missing pair requires.

6. **AI calls `get_allowed_test_identifiers`** *(Reqs2x server)* for each target function, discovering valid parameter paths, enum values, and global identifiers so the generated test cases use only syntactically valid names.

7. **AI generates one `.tst` test case per uncovered pair**, naming each case after the decision and the condition it independently exercises. For example, to close Decision #2's Pb pair (Salad independently determines the outcome):

   ```text
   TEST.UNIT:manager
   TEST.SUBPROGRAM:Add_Included_Dessert
   TEST.NEW
   TEST.NAME:MCDC_D2_Lobster_NonGreen_Wine
   TEST.NOTES:
   Covers Decision #2 Row 3: Entree=LOBSTER (T), Salad!=GREEN (F), Beverage=WINE (T).
   Paired with Row 1 to show Salad independently determines the decision.
   TEST.END_NOTES:
   TEST.VALUE:manager.Add_Included_Dessert.Order:<<malloc 1>>
   TEST.VALUE:manager.Add_Included_Dessert.Order[0].Entree:LOBSTER
   TEST.VALUE:manager.Add_Included_Dessert.Order[0].Salad:NO_SALAD
   TEST.VALUE:manager.Add_Included_Dessert.Order[0].Beverage:WINE
   TEST.VALUE:manager.Add_Included_Dessert.Order[0].Dessert:NO_DESSERT
   TEST.EXPECTED:manager.Add_Included_Dessert.Order[0].Dessert:NO_DESSERT
   TEST.END
   ```

8. **AI calls `validate_tst_file`** to check the generated script before importing.

9. **AI calls `import_test_script`** to bring the new tests into the environment, then **`execute_tests`** to run the full suite.

10. **AI calls `reports_custom("coverage")` again** and compares the pair totals against the baseline. Each previously uncovered pair should now be satisfied.

**What you see:** The AI raises the instrumentation level, reads the coverage report to identify every uncovered MC/DC pair along with its required input signature, adds one targeted test per pair, and reports the before/after pair totals — typically closing the gap to 100%.

> **Note:** Because each MC/DC pair has a precise input signature (one varying condition, the rest fixed) that the coverage report states explicitly, this workflow does not need `get_statement_groups` or `build_code_context`.

## Workflow 8: Create a Compound Test for a Cross-Function Requirement

> **Servers:** Base + Reqs2x + Docs  
> **Backend:** clicast

This workflow creates a **compound test** — a sequence of simple test slots executed in order — to validate a requirement whose observable behavior emerges from a chain of function calls (for example, "placing certain orders triggers the inclusion of a free dessert and updates the table's check total").

> **Now natively supported.** Compound tests are covered by the MCP servers' built-in guidance. Consulting the Docs server is optional and only needed for edge cases. You may still see a self-correction iteration or two, but expect this to be faster than before.

Typical use cases:

- An integration requirement spans several functions (place order → trigger inclusion logic → read back check total)
- The requirement's observable outcome only emerges after a sequence of calls operating on shared state
- You want an auditable, requirement-linked test that demonstrates end-to-end behavior without writing integration scaffolding

**Prerequisites:**

- A built VectorCAST environment with at least one existing test (useful as a syntax reference)
- Docs server (optional) for compound-test syntax edge cases not covered by built-in guidance

**Steps:**

1. **You ask:** "Add a compound test for a requirement related to a function calling `Add_Included_Dessert`. Consult the VectorCAST documentation for the compound-test syntax if anything is unclear."

2. **AI calls `get_vectorcast_guidance`** and **`vectorcast_terminology_and_fundamentals`**, loading general planning instructions and VectorCAST concepts.

3. **AI calls `get_testcases_syntax`** and it may optionally call `vectorcast_docs_query` *(Docs server)* for edge-case details.

4. **AI calls `get_allowed_test_identifiers`** *(Reqs2x server)* for each function that will participate in the sequence (e.g., `Place_Order`, `Get_Check_Total`), discovering valid parameter paths, stub return fields, and globals.

5. **AI drafts the `.tst` file** with:
   - Several simple test cases marked `TEST.COMPOUND_ONLY` (one per step of the integration — each `Place_Order` call, the final `Get_Check_Total`)
   - One `TEST.SUBPROGRAM:<<COMPOUND>>` entry whose `TEST.SLOT:` lines sequence the simple cases
   - `TEST.REQUIREMENT_KEY:` linking every case to the requirement (e.g., `FR27`)

   Condensed shape:

   ```text
   TEST.UNIT:manager
   TEST.SUBPROGRAM:Place_Order
   TEST.NEW
   TEST.NAME:COMPOUND_PLACE_ORDER_STEAK_FREE_PIE
   TEST.COMPOUND_ONLY
   TEST.REQUIREMENT_KEY:FR27
   TEST.VALUE:manager.Place_Order.Order.Entree:STEAK
   TEST.EXPECTED:uut_prototype_stubs.Update_Table_Record.Data.Order[0].Dessert:PIE
   TEST.END

   TEST.SUBPROGRAM:<<COMPOUND>>
   TEST.NEW
   TEST.NAME:FR27_PLACE_ORDERS_WITH_FREE_DESSERTS
   TEST.REQUIREMENT_KEY:FR27
   TEST.SLOT: "1", "manager", "Place_Order", "1", "COMPOUND_PLACE_ORDER_STEAK_FREE_PIE"
   TEST.SLOT: "2", "manager", "Place_Order", "1", "COMPOUND_PLACE_ORDER_LOBSTER_FREE_CAKE"
   TEST.SLOT: "3", "manager", "Get_Check_Total", "1", "COMPOUND_GET_CHECK_TOTAL_VERIFY"
   TEST.END
   ```

6. **AI calls `validate_tst_file`** and **`import_test_script`**. On the first attempt, subtle issues surface — missing space after `TEST.SLOT:`, missing `TEST.SCRIPT_FEATURE` flags, or a slightly wrong stub identifier.

7. **AI self-corrects by calling `export_test_script`** on an existing working test from the same environment, harvesting the exact syntax and flag set, then patching the `.tst` file and re-importing. This loop may run two or three iterations.

8. **AI calls `execute_tests`** on the compound entry (`unit="<<COMPOUND>>"`, `subprogram="<<COMPOUND>>"`, `test_name=<compound-name>`). All slots run in order.

9. **AI calls `reports_custom("actual")`** scoped to the compound test, then summarizes pass/fail and matched expected values.

**What you see:** The AI drafts a compound `.tst` from built-in syntax guidance, validates it, imports the passing version, executes the compound sequence, and reports the end-to-end integration outcome.

> **Note:** When a task is not yet handled natively, the same general pattern applies: prompt the AI to consult the Docs server for authoritative syntax, use `export_test_script` to harvest a working reference from the environment, and accept a few self-correction iterations before the test imports and runs.

## Workflow 9: Mirror Existing Unit Tests as Integration Tests

> **Servers:** Base + Reqs2x  
> **Backend:** clicast

This workflow adds **integration-level** test evidence for a requirement that already has unit tests. Unit tests drive the leaf function directly; integration tests drive the same requirement aspects through a higher-level entry point that transitively calls the leaf. 



**Typical use cases:**

- The requirement is implemented at a helper function and unit-tested there, but your process also requires verification through the top-level entry point of the component
- You want to confirm that the behavior verified at the unit level is preserved when the helper is invoked through its real call chain (with realistic upstream data flow and shared-state mutation)
- You're trying to create tests that are more independent from the implementation details
- You need one integration test per unit-test aspect, each linked to the same requirement key, executable as a single batch

**Prerequisites:**

- A built VectorCAST environment containing both the leaf function and the top-level entry point
- An existing unit-test `.tst` file for the requirement
- Requirements available in a supported format (JSON, CSV, Excel, or RGW)

**Steps:**

1. **You ask:** "Create integration tests for requirement `REQ-42`. Mirror each aspect covered by `req42_unit_tests.tst`, but drive them through `controller_tick` (the top-level entry point)."

> **Note:** It is not necessary to provide the respective unit test or respective unit tests to be able to generate these kinds of integration tests. However, providing relevant unit tests helps the coding agent understand the relevant context and code much quicker. It also helps the coding agent stay focused on the problem being solved and not going off the rails while search for relevant information. 

2. **AI calls `get_vectorcast_guidance`** and **`local_environment_context`**, establishing planning context and discovering the environment and existing test files.

3. **AI calls `read_requirements`** *(Reqs2x server)* to load `REQ-42`'s description and aspects from the configured requirements source.

4. **AI reads the existing unit-test file** (`req42_unit_tests.tst`) and catalogs the aspects each case covers — for example: *"warning icon hidden when `show_warning=FALSE`"*, *"warning icon shown when `show_warning=TRUE`"*, *"critical icon hidden when `show_critical=FALSE`"*, and so on.

5. **AI calls `build_code_context`** *(Reqs2x server)* on the top-level entry point. This extracts the minimal source code information needed to map which top-level inputs propagate down into the leaf function's arguments and globals.

6. **AI calls `get_allowed_test_identifiers`** *(Reqs2x server)* on the top-level entry point, obtaining the valid input-parameter paths, expected-value paths, and globals available at the integration level.


7. **AI drafts one integration `.tst` per unit-test aspect**, each:

   - Pointing at the top-level entry point via `TEST.SUBPROGRAM:controller_tick`
   - Setting every input along the call chain that the leaf function ultimately reads
   - Carrying `TEST.REQUIREMENT_KEY:REQ-42` for traceability
   - Asserting the observable effect on the top-level outputs or shared globals

   Condensed shape:

   ```text
   TEST.UNIT:controller
   TEST.SUBPROGRAM:controller_tick
   TEST.NEW
   TEST.NAME:integ_req42_warning_icon_hidden_when_flag_false
   TEST.REQUIREMENT_KEY:REQ-42
   TEST.NOTES:
   Mirrors unit case warning_icon_visibility_hidden.
   Drives controller_tick -> update_display -> render_status_icons
   with config.show_warning=FALSE and status.warning_active=TRUE.
   Verifies the rendered icon state is HIDDEN on the top-level output.
   TEST.END_NOTES:
   TEST.VALUE:controller.controller_tick.inputs:<<malloc 1>>
   TEST.VALUE:controller.controller_tick.inputs[0].config.show_warning:0
   TEST.VALUE:controller.controller_tick.inputs[0].status.warning_active:1
   TEST.EXPECTED:controller.controller_tick.outputs[0].display.warning_icon_state:HIDDEN
   TEST.END
   ```

9. **AI calls `validate_tst_file`** for each generated test, then **`import_test_script`** to load them into the environment. Subtle syntax issues (missing `TEST.SCRIPT_FEATURE` flags, slightly wrong field paths) may surface on first import; the AI self-corrects by diffing against the exported template.

10. **AI calls `execute_tests`** on the new integration tests, then **`reports_custom("actual")`** scoped to the top-level entry point to generate an execution-results report.

11. **AI calls `export_test_script`** one more time, scoped to `controller_tick`, to produce a single combined `.tst` file containing the full integration suite alongside the per-aspect files.

12. **AI reports a mapping** — unit case → corresponding integration case → aspect covered → pass/fail — so you can confirm at a glance that every requirement aspect has matching unit and integration evidence.

**What you see:** The AI reads the requirement and the existing unit-test file, enumerates the aspects each unit case covers, drafts one integration test per aspect driven through the top-level entry point, validates and runs the suite, and delivers both per-test files and a combined export along with a unit-to-integration mapping table.

> **Note:** The key challenge is mapping leaf-level inputs to top-level inputs. `build_code_context` is essential because it tells the AI which fields on the top-level inputs and which globals propagate into the leaf function (or any arbitrary function), while doing so in a very efficient way. This can then be expanded by the AI agent searching for any missing info using built-in general purpose search tools. Relying exclusively on such tools makes the overall process much slower and less token efficient.

## Workflow 10: From a Project Build to a VectorCAST Environment (vcshell)

> **Server:** Base  
> **Backend:** clicast

This workflow turns an ordinary C/C++ project that compiles into a VectorCAST environment, with the include paths, defines and compile options taken from the real build instead of typed out by hand.

**Prerequisites:**

- A C/C++ project that builds from the command line, and the toolchain it needs
- The AI assistant has terminal access to execute commands
- A clean tree to build from: a build with nothing to do records nothing

**Steps:**

1. **You ask:** "Record my build with vcshell and create a VectorCAST environment for `s1.cpp` out of it."

2. **AI calls `vcshell_guidance`**, loading the capture workflow, the checklist for an empty capture, and how to look up an option beyond the typed fields in the docs.

3. **AI calls `vcshell_database`** (action `record`) with the project directory as `cwd` and your normal build command in the `build` group (`build={"build_command": "make all"}`). The server returns the vcshell command that wraps the build; the AI runs it in the terminal, and vcshell records every compile and link sub-process into `vcshell.db` while the build runs.

4. **AI calls `vcdb_query`** (query `summary`), reading back the tags, the compiler verbs, the source-file count (and the files other recorded compilers built), the applications, the top-level build command, whether a recorded verb matches `CCAST_.CFG`, and a suggested compiler-template keyword.

5. **AI calls `environment_builder`** (action `list_templates` with that keyword, then action `set_compiler`) if the summary reports no `CCAST_.CFG`, and runs the returned command. That writes `CCAST_.CFG` in the project directory, after which every vcdb query works without `database.cmd_verb`.

6. **AI writes the `.env` script.** The database replaces `ENVIRO.SEARCH_LIST`: two lines, `ENVIRO.VCDB_FILENAME` (absolute path to `vcshell.db`) and `ENVIRO.VCDB_CMD_VERB` (the compilers to read, comma-separated with no spaces: every `CCAST_.CFG` compiler, plus a compiler cache or a second compiler that holds sources, as the summary's hint gives them), point VectorCAST at the capture, and no search-list or include lines are needed because the build takes them from the database. The units under test are picked with `ENVIRO.STUB_BY_FUNCTION` or `ENVIRO.UUT` lines as usual.

7. **AI calls `environment_builder`** (action `validate_script`, then action `build` with `cwd` set to the project directory) and runs the emitted command. When the build used a program that no compiler template names, the summary asks you whether it is your compiler; your answer is kept in `vcshell.mcp.decisions.json` beside the database, so later reads and builds do not ask again while that program compiles the same files (delete an entry to be asked again). A good build log says "Obtaining library include directories from vcshell database." and ends "Environment built Successfully".

8. **AI continues with the test tools** on the built environment: `set_coverage_type`, `import_test_script`, `execute_tests`, `reports_custom`.

**What you see:** The AI records your build once, reports what was captured, creates the compiler configuration if there is none, writes a short `.env` with two database lines in place of a hand-written search list, and hands you a built environment ready for tests.

Record when the build can run here; import when it can't. The choice is yours: a recording sees through scripts and wrappers and records link commands, but needs the toolchain and a clean build here; an import runs nothing and knows only what the commands say. To import a `compile_commands.json` (CMake, Bear and most CI pipelines write one), import that file with `vcshell_database` (action `import_commands`, `commands={"compile_commands": "<absolute path to the JSON>"}`), which converts each entry into a recorded compile in its own directory, and continue from step 4 exactly as after a recording. An entry whose command cannot be shown to start with a compiler is left out rather than imported under a wrapper's name: the result's status is `partial`, and the left-out commands are in `vcshell.mcp.left_out.cmds.txt`, and the agent asks you how they get in (see the `vcshell_database` reference).

The same database answers questions after the build: `vcdb_query` answers per-file questions about the build (`command`, `includes`, `defines`, `file_info`, `paths`, `apps`), which is how you check that a unit's options are the ones the build really used.


# Troubleshooting

## My coding agent is struggling with a task or a specific VectorCAST concept

- Try explicitly instructing the agent to perform a detailed search over VectorCAST documentation for all the relevant information before creating a plan for the solution or when encountering issues that need fixing. A good example for this is creating compound tests which is not yet supported natively by the MCP tools.
- Try breaking down the problem and delegating the separate subproblems to different agent sessions. For example, instruct the agent to create tests for a single requirement or only for the requirements related to a single function, instead of the whole environment.
- Increase the token limits for thinking effort or pick a higher thinking effort (depending on which exact settings are available for your coding agent or model)

## My coding agent is being too slow and deliberate

- Try picking a smaller AI model and/or reducing the token limits for thinking effort for a particular task.
- Instruct it to skip the planning phase.

## I am running into network timeouts

- Your agent might be handling a complex, longer running task with high thinking effort. Try instructing the agent to delegate some of the output generation to subagents or reduce thinking effort.
- A common example is generating multiple complex integration tests in a single tst script. Focusing on creating each integration test separately at planning time or delegating the creation of separate tst scripts to subagent after the initial analysis is done can help. We will be "baking in" such workflows into the MCP servers and instructions.

## I am not getting detailed/precise enough answers to my queries over VectorCAST documentation

- Try explicitly instructing the coding agent to give a detailed and actionable answer and use as many tool calls as needed.
- Try describing the desired outcome in more detail.

## The AI returns commands but nothing happens

**Backend:** clicast

The clicast backend does not execute commands directly. It returns shell commands for the AI to run. Ensure:

- Your AI assistant has terminal/shell access (in VSCode, the `runCommands` built-in tool must be enabled).
- The AI is not just displaying the command but actually executing it.

## Connection refused / vcastqt not responding

**Backend:** vcastqt

The vcastqt backend communicates via TCP socket. Ensure:

- `vcastqt` is running before starting the MCP server.
- Connection information is available at `~/.vcast_remote_port`.
- The firewall is not blocking local TCP connections.

## "No environment open" (exit code 2)

**Backend:** vcastqt

A test or report operation was attempted before an environment was open. Only one environment can be open at a time; the vcastqt server opens environments as needed, so this usually points at an environment that does not exist or failed to open.

## "Environment not built" / master.db not found

An operation was attempted that needs a built environment that does not exist yet. A built environment is produced by `environment_builder`'s `build` action.

## vcdb reports "CLICAST Template not Set"

There is no `CCAST_.CFG` in the directory vcdb ran in, so vcdb does not know how the recorded compiler spells "include", "define", "compile only" and "output file". Create the file with `environment_builder` action `set_compiler` (find the tag with action `list_templates` and the first of the `suggested_template_keywords` that `vcdb_query(query="summary")` reports; more than one means several families' templates use that compiler, and the build's toolchain decides) and run the command it returns in that directory. For a one-off read, pass `database.cmd_verb` instead: with it and no `CCAST_.CFG` the server adds the GNU/MSVC flag spellings vcdb insists on and reports them as `auto_options`. The `summary`, `verbs`, `tags` and `dump_commands` queries read without either.

## vcdb reports "DB is not a SQLite Database"

The file given as the database is a `compile_commands.json`, not a vcshell database; vcdb reads SQLite only, and `vcdb_query` reports the status `not_sqlite` for it. Import the JSON with `vcshell_database` (action `import_commands`, `commands={"compile_commands": "<absolute path to the JSON>"}`) and query the `vcshell.db` it writes. VectorCAST can also build an environment straight from the JSON, by naming it in `ENVIRO.VCDB_FILENAME`, in which case it writes `VCAST_COMPDB_OPTIONS_RULES` and `VCAST_COMPDB_TRANSFORM_PASS` into `CCAST_.CFG`, but vcdb then has no database to read and Manage cannot create environments from it, so the import is the recommended path.

## Some files or applications are missing: a second compiler

vcdb reads a database with the compilers that `CCAST_.CFG`'s `C_COMPILE_CMD` and `C_ALT_COMPILE_CMD` name. A build that compiled C with `gcc` and C++ with `g++`, read under a C template's `gcc`, therefore leaves out what `g++` compiled or linked. `vcdb_query` says so: `summary` counts each program's sources in `compiled_by`, `files`, `apps` and `app_files` add a hint, and a per-file read of such a file reports `verb_not_recorded` and names the compiler that built it. Read everything with `database={"cmd_verb": ["gcc", "g++"]}`. For every read, use a C++ compiler template (its `C_ALT_COMPILE_CMD` is the C compiler) or `vcshell_database` action `set_aliases` with `aliases="gcc=g++"`, which rewrites the database and so waits for your answer. An environment build takes the same list: `ENVIRO.VCDB_CMD_VERB: gcc,g++`.

## Environment build from a vcshell database fails with "Could not find unit"

A vcshell database records absolute paths, so a checkout that has moved (a new path, a different machine) no longer matches the tree on disk. Rewrite the recorded paths with `vcshell_database` action `rebase`, passing the `move` group {from_path, to_path}: one file exactly as the database recorded it, and that same file where it is now; vcdb derives the new root from the pair. For a moved tree, a single query can pass `options={"extra_args": ["--prefix=<new root>"]}` instead, but that option is not permitted after a rebase; it does not reach copies a build compiled in a temporary directory, because the recorded top directory is still there.

## VECTORCAST_DIR not set

The Docs server requires the `VECTORCAST_DIR` environment variable. Set it in your `mcp.json` configuration or your shell profile.

## Reqs2x tools fail with sampling errors

The following tools use the MCP sampling protocol to call back into your MCP client's LLM:

- `decompose_requirements`
- `trace_requirements_to_code`
- `generate_traceability_matrix`

If your client does not support sampling:

- The tools fall back to a server-side LLM provider when one is configured via the `VCAST_REQS2X_<PROVIDER>_*` environment variables (e.g. `VCAST_REQS2X_OPENAI_API_KEY` + `VCAST_REQS2X_OPENAI_MODEL_NAME`).
- If no provider is configured either, the tools return a manual recipe so the calling model can do the work itself, less efficiently than the tuned pipeline.
- `generate_traceability_matrix` needs a model only for requirements that lack a unit or a function. With an already-traced source it converts and exports without one, on any host.
- The remaining Reqs2x tools (guidance, requirements I/O, code analysis, identifiers) work without sampling.

## A generated test imports cleanly, but a value has no effect or a char stores the wrong number

VectorCAST accepts these scripts without complaint, so the symptom is a test that passes or fails for the wrong reason. The usual causes are the ones `get_allowed_test_identifiers` flags in its `notes` and `call_tree`:

- A `TEST.VALUE` on a `[STUB INPUT]` slot. The code under test overwrites it at the call; the value belongs in a `TEST.EXPECTED`.
- A numeric literal on a `[CHAR-TYPED]` slot. `0` stores the character `'0'` (48); write `\x00`.
- A member set on a class-typed path without its `<<constructor>>` line, or an index set on a pointer that was never allocated with `<<malloc n>>`.
- A `TEST.STUB` line for a callee the call tree labels "Always stubbed, TEST.STUB rejected" or "Cannot be stubbed"; VectorCAST rejects the test case.
- `TEST.VALUE` lines on the slots of a callee the call tree labels "Unstubbed by default" when no `TEST.STUB:<unit>.<callee>` was added: the real code runs and the values never take effect.

Ask the AI to call `get_allowed_test_identifiers` for the function and reconcile the test against the list, its notes and its call tree.

## Exit Code Reference (vcastqt)

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | Generic error |
| 2 | No environment open |
| 3 | Item not found (unit/subprogram/test doesn't exist) |
| 4 | Invalid parameters |
| 5 | File/path error |
| 6 | Validation failed |

# Appendix: Tool Reference

Detailed parameter listings for every tool across all three servers.

## Base Server Tools

### Guidance and Context

**`get_vectorcast_guidance`**

Returns planning guidance and ordering rules. Called automatically when the `vectorcast_planning_guidance` prompt is used; otherwise must be enforced via custom instructions.

- Parameters: none
- Backend: both

**`vectorcast_terminology_and_fundamentals`**

Returns VectorCAST concepts, terminology, and fundamentals.

- Parameters: none
- Backend: both

**`get_testcases_syntax`**

Returns the complete `.tst` file syntax reference.

- Parameters: none
- Backend: both

**`local_environment_context`**

Scans a workspace directory for VectorCAST environments and files.

- Parameters: `workspace_dir` (string, required): path to the workspace
- With the `vcastqt` backend it also reports what the GUI has open and its working directory (`gui`), since the user may have opened another environment, closed it or changed the directory.
- Backend: both

### Environment Management

**`environment_builder`**

Create, build, and maintain a single environment from source files. One `action`-based tool covering the whole lifecycle. `language` is `c` (C/C++, default) or `ada`.

- Actions: `list_templates`, `set_compiler`, `validate_script`, `build`, `export_script`, `rebuild`, `incremental_rebuild`, `update`, `extract`, `unit_options`, `delete`.
- Parameters: `action` (string, required), `language` (string, optional), `env`, `script_path`, `output_path`, `compiler`, `artifact`, `unit`, `keyword` (all optional; which apply depends on the action). `validate_script` checks, and `build` builds from, the `.env` at `script_path`.
- Backend: `list_templates` and `validate_script` are backend-independent (they run no commands). `build`/`export_script`/`rebuild`/`incremental_rebuild`/`set_compiler` work on both backends; on vcastqt, `delete` closes the environment in the GUI and leaves its files on disk; `update`, `extract` and `unit_options` are clicast-only.
- The `extract` action pulls a log or report (build log, compile/link errors, unstubbed entities, ...) from an already-built environment to a file — useful for inspecting a rebuild or the entities that were not stubbed. A *failed initial build* is diagnosed from the build command's own output, not `extract`. The `.env` (ENVIRO.*) reference and from-scratch workflow are documented by `environment_builder_guidance`.
- The `unit_options` action (clicast, C/C++) prints the unit-specific compile options a built environment compiles `unit` with: for an environment built from a vcshell database, the unit's defines as `-D` options. A `rebuild` names it in its result, so the AI can confirm that the environment took the build's current defines.

**`environment_builder_guidance`**

Read-only reference for building an environment from sources: workflow, per-action rules, the ENVIRO.* `.env` script reference (C/C++ and Ada), and the build-failure diagnosis order.

- Parameters: none
- Backend: both

### Build Capture (vcshell)

**`vcshell_guidance`**

Read-only reference for build capture: what vcshell, `vcshell.db` and vcdb are, the record-then-inspect workflow, the `dir::`/`cmd::` command-file format for importing commands, the limitations that cause an empty capture, how to pick the command verb, and how the database hands off to environment creation. It ends with what the options beyond the typed fields cover and how to look one up in the docs. Call it before the first `vcshell_database` call in a session.

- Parameters: none
- Backend: clicast only; the vcastqt GUI cannot build an environment from a vcshell database, so in vcastqt mode these tools are not listed. Runs no commands

**`vcshell_database`**

Create and maintain a vcshell build database. vcshell wraps your normal build command, records every compile and link sub-process into `vcshell.db` in `cwd`, then lets the build run. One `action`-based tool; the database is cumulative, so a second record or import into the same file and tag adds to what is there.

- Actions: `record`, `import_commands`, `set_aliases`, `rebase`, `set_path_type`, `search_replace`.
- Parameters: `action` (string, required), `cwd` (string, required, absolute path to the directory holding the database); `aliases` (`set_aliases`, comma-separated `<CCAST_.CFG verb>=<recorded verb>` pairs, for example `gcc=cc`); `user_decisions` (`set_aliases` and `rebase`, your answer as the refusal spells it, for example `['set-aliases:gcc=cc=write']`); `extra_args` (any action); groups: `database` {db, tag, cfg_dir, cmd_verb} which capture to write, omitted for `vcshell.db` in `cwd` with its default tag (`cmd_verb` is the reader's parameter and is refused here, `cfg_dir` applies to the four vcdb actions only); `build` {build_command, cmd_verbs, echo, extensions, background, propagate_env, debug} the build to wrap, `record` only, with the build command required there; `commands` {entries, file, compile_commands} the commands to put in the database, `import_commands` only, exactly one of the three, with `compile_commands` the absolute path of a Clang JSON compilation database (`compile_commands.json`, as CMake writes it with `CMAKE_EXPORT_COMPILE_COMMANDS=ON`) that the server converts into the database; `move` {from_path, to_path} where the recorded tree went, `rebase` only; `path_class` {path, kind (`SEARCH`, `LIB` or `TYPE`, default `SEARCH`), recursive} how the environment builder should treat one recorded directory, `set_path_type` only; `substitution` {search, replace, backup} the text substitution to make across every recorded command line, `search_replace` only. Each group is optional as a whole and every field inside it is optional, but a misspelled field name is rejected rather than ignored, and a group filled for another action is rejected by name.
- Example: `vcshell_database(action="record", cwd="/home/me/proj", build={"build_command": "make all"})`; a rebase is `vcshell_database(action="rebase", cwd="/home/me/proj", move={"from_path": "/old/src/manager.c", "to_path": "/home/me/proj/src/manager.c"})`; an import of a compilation database is `vcshell_database(action="import_commands", cwd="/home/me/proj", commands={"compile_commands": "/home/me/proj/build/compile_commands.json"})`.
- Write mode: `record` never writes here, it only ever returns the vcshell command for you to run, because the build needs your compiler, your licences and your time; a build command that chains several (`make clean && make all`) is handed whole to the shell (`sh -c '...'`, or `cmd /c` on Windows) so that all of it is recorded, and so on POSIX is one that sets variables in front of itself (`CPATH=inc make`), which vcshell alone would try to run as the program. vcshell stores only the environment it starts in: an include variable such as `CPATH` set by the build is invisible to reads, and the environment build reads neither kind, so a unit including a header only that variable finds needs it set for every `clicast` run of the environment. The five actions that do write a database (`import_commands`, `set_aliases`, `rebase`, `set_path_type`, `search_replace`) execute in the server by default; with `VCAST_MCP_EMIT_VCSHELL_WRITES` set they return the exact command instead, and with `VCAST_MCP_DISABLE_VCSHELL_WRITES` set they are refused. The tool's annotations follow: destructive when the writes execute (they rewrite the database in place), a write but not a destructive one when they are handed back (`import_commands` still writes the command file it hands over), read-only when they are refused.
- Backend: clicast only; the vcastqt GUI cannot build an environment from a vcshell database, so in vcastqt mode these tools are not listed.
- `rebase` is the fix for a recorded tree that has moved, or for copies the build compiled and deleted; it rewrites every recorded path, so it too waits for your answer in `user_decisions`, and the `summary` decision fills in both paths from a recorded file and the same file in your project. `set_aliases` makes a recorded verb that differs from the one in `CCAST_.CFG` answer to both names. It rewrites the database for every later reader, so the agent asks you first and passes your answer in `user_decisions`; reading with a verb list reaches the same commands without a write. After the write it checks that each alias took: vcdb rewrites the first place the recorded name appears in each command, so a launcher in a directory of the same name (`/opt/ccache/ccache`) gets its directory rewritten instead, with exit 0. The action then restores the database and reports `alias_not_applied`.
- A source compiled more than once with different defines or include directories (a lint pass after the compile, a test build) is answered from the last command recorded among the compilers read, by vcdb and by the environment build alike. The `summary` shows the differing commands and asks you which one is the build's; recording again without the other pass is the fix. With several tags in one database this is not checked, and the summary says so.
- A `compile_commands.json` import reports how many entries were read and written, and how many ran through a compiler launcher (`ccache`, `sccache`, `distcc`, `icecc`) or another wrapper in front of a known compiler, which was removed so that the compiler is the recorded verb. A launcher passes the command on unchanged; a wrapper can add options of its own, so the lines it was removed from are written to `vcshell.mcp.wrapped.cmds.txt` and the agent asks you whether it does. Entries that cannot be shown to start with a compiler are left out: the status is `partial`, the result names the file holding them and lists their source files by kind, and the agent puts the ways in to you, none of which runs anything: whether an unknown first program is your compiler (then those lines are imported unchanged and read with it in the verb list), or the real compile line from a build log, the build's owner or the script the command runs (a line worked out from a script is shown to you first). Without either, those files stay out of the database: an environment can be built from the rest, and they cannot be units under test. The JSON carries no link commands, so the applications list stays empty, which an environment build does not need.

**`vcdb_query`**

Read what a vcshell database recorded about a build. Runs vcdb in `cwd` (where `vcshell.db` and `CCAST_.CFG` live) and returns JSON. Reads always execute in the server, whatever the write switches say; the vcdb commands that write a database are refused by name.

- Queries: `summary` (start here after a record: counts and the facts the next step needs, with each list in it cut to 20 entries and the cut reported under `truncated`; `files`, `apps`, `verbs` and `tags` list everything), `files`, `command`, `includes`, `defines`, `options`, `preprocess_options`, `file_info`, `apps`, `app_files`, `link_command`, `paths`, `all_command_lines`, `dump_commands`, `verbs`, `tags`. Any exact vcdb command name from the documentation (for example `gettopdir`, `showpathtypes`) is accepted as `query` too.
- Parameters: `query` (string, required), `cwd` (string, required, absolute), `file`, `app`; groups: `database` {db, tag, cfg_dir, cmd_verb} which capture to read, omitted for `vcshell.db` in `cwd` with its default tag; `options` {abspath, filter, omit, with_dir, option_prefix, libraries, multiple, flags, max_lines, output_file, extra_args} how the answer is shaped, that is the vcdb modifiers, truncation (`max_lines`, int, default 400) and where to write the full answer. `abspath` defaults to true; the modifiers `omit`, `with_dir`, `option_prefix`, `libraries`, `multiple` and `flags` are each rejected on a query they do not apply to.
- Example: `vcdb_query(query="defines", cwd="/home/me/proj", file="manager.c", database={"tag": "release"})`.
- Backend: clicast only; the vcastqt GUI cannot build an environment from a vcshell database, so in vcastqt mode these tools are not listed. Read-only
- Without a `CCAST_.CFG`, most queries need `database.cmd_verb`; `summary`, `verbs`, `tags` and `dump_commands` do not, and `all_command_lines` needs the file (`cmd_verb` does not rescue it). `file` accepts a basename unless the file is recorded more than once.

### Coded Tests *(clicast only)*

**`coded_tests`**

Create and manage C++ vunit coded tests. Coded tests are a C/C++ feature (no Ada equivalent).

- Actions: `enable` (turn on coded-test support on a built env: sets `VCAST_CODED_TESTS_SUPPORT` and rebuilds), `create` (skeleton file attached to a unit), `add` (attach an existing file), `refresh` (re-scan after editing — mandatory).
- Parameters: `action` (string, required), `env`, `unit`, `file_path` (optional; which apply depends on the action).
- Backend: clicast only. Coded tests are executed through `execute_tests`, where they appear as `<unit>.coded_tests_driver`.

**`coded_tests_guidance`**

Read-only reference for coded tests: the enable-before-build prerequisite (and the crash signature when skipped), the workflow, the vunit test/fixture skeleton, assertion families, mocking, and the `TEST.CODED_TESTS_FILE` script form.

- Parameters: none
- Backend: clicast only

### Test Execution

**`execute_tests`**

Run test cases. Scope depends on which optional parameters are provided.

- Parameters: `env` (string, required), `unit` (string, optional), `subprogram` (string, optional), `test_name` (string, optional), `verbose` (bool, optional)
- Backend: both

### Test Scripts and Validation

**`import_test_script`**

Import test cases from a `.tst` file into an environment.

- Parameters: `env` (string, required), `path` (string, required)
- Backend: both

**`export_test_script`**

Export test cases to a `.tst` file. Scope narrows with optional parameters.

- Parameters: `env` (string, required), `output_path` (string, required), `unit` (string, optional), `subprogram` (string, optional), `test_name` (string, optional)
- Backend: both

**`test_script_template`**

Generate a template `.tst` file showing valid syntax and parameter ranges. It covers the whole environment and on large environments can take very long or time out; with the Reqs2x server connected, the AI uses `get_allowed_test_identifiers` for one function instead.

- Parameters: `env` (string, required), `output_path` (string, required)
- Backend: both

**`validate_tst_file`**

Validate `.tst` file syntax. Returns errors or confirms validity.

- Parameters: `path` (string, required): absolute path of the `.tst` file; the server reads it from disk
- Backend: both (no backend dependency, pure validation)

**`test_actuals_to_expected`**

Promote actual test results to expected values.

- Parameters: `env` (string, required), `unit` (string, optional), `subprogram` (string, optional), `test_name` (string, optional), `force` (boolean, default false)
- `force` allows overwriting expected values a test case already carries. The GUI asks before doing that, so the `vcastqt` backend leaves such test cases alone unless `force` is set; `clicast` never asks, so the flag changes nothing there.
- Promoting actuals rewrites and saves the test cases, which invalidates their stored results — promoting a second time needs another run first.
- Backend: both

**`test_delete`**

Delete test case(s). Omitting parameters broadens the scope.

- Parameters: `env` (string, required), `unit` (string, optional), `subprogram` (string, optional), `test_name` (string, optional)
- Backend: both

### Test Case Management (vcastqt only)

Like every tool that acts on an environment, these name it in `env` (its absolute path). The GUI does nothing when that is not the environment it has open, and the answer says which one is open (in `env_check`), so an environment the user opened meanwhile is never changed by mistake.

**`insert_test_case`**

Create a new test case.

- Parameters: `env` (string, required), `unit` (string, required), `subprogram` (string, required), `name` (string, optional)
- Backend: vcastqt

**`rename_test_case`**

Rename an existing test case.

- Parameters: `env` (string, required), `unit` (string, required), `subprogram` (string, required), `old_name` (string, required), `new_name` (string, required)
- Backend: vcastqt

**`set_input_value`**

Set a TEST.VALUE for a test parameter. Parameter path uses dot notation.

- Parameters: `env` (string, required), `unit` (string, required), `subprogram` (string, required), `test_name` (string, required), `parameter_path` (string, required), `value` (string, required)
- Backend: vcastqt

**`set_expected_value`**

Set a TEST.EXPECTED for a test parameter.

- Parameters: `env` (string, required), `unit` (string, required), `subprogram` (string, required), `test_name` (string, required), `parameter_path` (string, required), `value` (string, required)
- Backend: vcastqt

**`set_display_in_report`**

Control parameter visibility in reports (`show`/`hide`/`clear`).

- Parameters: `env` (string, required), `unit` (string, required), `subprogram` (string, required), `test_name` (string, required), `parameter_path` (string, required), `state` (string, required)
- Backend: vcastqt

### Coverage

**`toggle_coverage`**

Enable or disable coverage monitoring.

- Parameters: `env` (string, required), `enabled` (bool, required)
- Backend: both

**`set_coverage_type`**

Set coverage instrumentation type.

- Parameters: `env` (string, required), `coverage_type` (string, required). Allowed values: `None`, `STATEMENT`, `BRANCH`, `MC/DC`, `STATEMENT+BRANCH`, `STATEMENT+MC/DC`, `FUNCTION`, `FUNCTION+FUNCTION_CALL`, `ALL`
- Backend: both

**`covered_by_analysis`** (clicast only)

Import Covered By Analysis (CBA) marks into a C/C++ unit-test environment, marking code that tests cannot reach as covered by a written analysis.

- Imports a `.cba` file of `<source file>:<lines>` entries, e.g. `manager.c:48`, `manager.c:54-55` or `manager.c:57,58`, as one result named after the file, with optional `notes` as the justification. Source files match by base name; line numbers refer to the source as it was when the environment was built.
- Parameters: `env` (string, required), `file_path` (string, required, a `.cba` file), `notes` (string, optional; text or an absolute path to a notes file, without lines starting with `RESULT.CBA.`).
- Coverage must be instrumented first, and re-applying the coverage type clears every CBA mark. clicast exits 0 even when entries fail; each failed entry is an `(E)` line in its log.
- Backend: clicast only. Unit-test environments only (for Cover environments use `cover_environment` action `import_cba`); Ada environments are not supported. CBA results cannot be deleted from the command line (delete them in the VectorCAST GUI). View them with `reports_custom` `report_type=cba`.

**`cover_environment`** (clicast only)

Measure code coverage of a whole C/C++ application with a VectorCAST Cover environment (`.vcp`). Your own builds and runs produce the coverage; the tool brackets them.

- Actions: `create`; `add_sources` (a source folder, plus the file with `main()`); `instrument` (through the user's build with `build_command`, sources untouched; or in place with `.vcast.bak` backups); `uninstrument` (restores in-place sources, discards collected coverage); `add_result` (the `TESTINSS.DAT` of each run); `report` (`aggregate`, `management`, `metrics`, `cba`, `probe_output`); `import_cba`.
- Parameters: `action` (string, required), `env` (string, required), plus `source_dir`, `main_file`, `coverage_type`, `build_command`, `vcshell_db`, `result_file`, `result_name`, `report_type`, `file_path`, `notes` (optional; which apply depends on the action).
- Backend: clicast only. Limits: the build must call a compiler VectorCAST can intercept, such as GNU `gcc`/`g++` (VectorCAST's bundled MinGW template instruments nothing); paths and names must not contain spaces or shell characters; and an environment stays with the way it was first instrumented (through your build, or in place), because switching corrupts its coverage.

**`probe_points`** (clicast only)

Have VectorCAST add C/C++ code at a place in a unit-test or Cover environment. Use it to see values while tests or the application run, to check them with asserts in unit tests, or to give each test case of one program run its own coverage result. VectorCAST adds the code when it compiles or instruments the unit; you do not edit the source.

- Actions: `add` (a probe the server writes from a place and the values to print, or your own `.pp` probe point file); `list`; `enable`, `disable`, `remove` (by probe ID). On a Cover environment also `statements` (where probes can go: statements, or under BRANCH or MC/DC coverage alone only decisions; under FUNCTION coverage only a function's entry), `status` (which probes the built program holds), `output` (what the probes printed), and `coverage_slice` with `split` (coverage per test case, below).
- Parameters: `action` (string, required), `env` (string, required, the `.vce` or `.vcp` file, or the environment directory), plus `file_path`, `probe_id`, `unit`, `function`, `statement`, `position`, `values`, `condition`, `code`, `result_name`, `marker`, `boundaries` (optional; which apply depends on the action).
- Seeing or checking values: say what you want to know, for example "the arguments of `door_on_event` at every call while the suite runs". On a Cover environment the agent picks the place, adds a probe that prints the values, instruments through your build, runs your program, reads the values back and removes the probe. A change takes effect the next time the environment is instrumented; instrumenting through your build keeps the stored results. What each stored run printed is also in the `cover_environment` `probe_output` report. In a unit-test environment each change is compiled into the test harness at once. Asserts appear in the execution report as expected values; printed output appears there only when the `STANDARD_OUTPUT` option is set to `Redirect`.
- Coverage per test case: when one run of the program executes many test cases, as a system test of an ECU does, the agent can store one coverage result per test case. `coverage_slice` puts a probe at each boundary between test cases, and after you run the program `split` stores one result per test case. This needs four coverage options. Until they are set back, they change how your program records coverage, for every environment in that folder and every later run: it keeps its coverage in memory until a dump or its exit, each run adds to the `TESTINSS.DAT` it finds, and it writes its coverage when it exits. So the agent asks you before it sets them, and tells you the command that sets them back as they were; either takes effect the next time the environment is instrumented.
- What a test case's result holds at its start: the code where the test case starts. At a function's entry that is the function's declarations, its first statement, its entry branch or MC/DC entry point, its function coverage, and the calls to it. VectorCAST counts some of it before the boundary's probe runs; `split` moves that into the test case, lists every move in `<env>_probes/split_moves.log` beside the environment, and the agent tells you it did. The statement that holds a call stays in the test case before: with `work_b(4); work_b(2);` and a test case starting at each entry of `work_b`, the call `work_b(2)` is in the second test case and the statement `work_b(2);` in the first. In C, what a function's declarations call or decide is not moved. When a test case starts at the entry of such a function, the agent asks you to set `VCAST_FUNC_PROBE_BEFORE_DECL`, which puts entry probes before the declarations, so that coverage is in the test case the entry starts; it also names the entry probes the option would make fail the build or read another variable. If you decline, the agent sets the option to FALSE and does not ask again, and that coverage stays in the test case before. A run made before the environment was instrumented again may number its lines differently; VectorCAST still adds it as a result, `split` moves nothing for it and says so, and the agent asks you to run the program again.
- Say where a test case starts and ends. The program under test does not know that; only what runs the tests does. Usually a tester in another process runs them (a test bench or a test automation tool), and the program can tell a test case only by something the tester sends, such as a frame or a diagnostic request that carries the test case's number at its start and another at its end. Put this in your prompt, your project instructions or a skill, for example: "Our tester sends frame 7FF with the test case's number when a test case starts, and 7FF with 0 when it ends." When the test code is part of the program, name the function that starts each test case instead. If you say nothing, the agent proposes what it found and asks before it slices. You can then name a marker, have the tester send one, run the program once per test case, or accept a slice at the first input of each test case; in that last case each result also holds what runs until the next test case starts, and its name ends in `_to_next_start`.
- An entry probe runs before the function's declarations in C++, and in C with `VCAST_FUNC_PROBE_BEFORE_DECL` set. There the function's own variables do not exist yet: a probe that reads one fails the build, or reads a variable of the same name declared outside the function. Before writing an entry probe, the server reads where the function declares each name the probe reads, and refuses such a probe, naming the declaration. It does this only when a name the probe reads is written in the function's body and not in its header. It offers the exit, or a statement after the declaration, instead. When the preprocessed unit does not show the function where VectorCAST's coverage description puts it, the probe is written, and the answer says it was not checked and why.
- The agent is told to use probe points to see or check values, and to force a value or patch code with them only when you ask, because coverage then credits code that only the forced value reached.
- Backend: clicast only. Ada unit-test environments are refused.

### Reports

> **Note:** The clicast and vcastqt backends use different names for equivalent report types: `actual` = `execution_results`, `test` = `test_case_data`, `coverage` = `aggregate_coverage`. Use the names that match your active backend.

**`reports_custom`** (clicast only)
Generate a report and save to file.

- Parameters: `report_type` (string, required, one of `actual|cba|coverage|full|management|metrics|test`); `env` (string, required); `output_path` (string, optional); `unit` (string, optional); `subprogram` (string, optional); `test_name` (string, optional)
- Argument rules: `subprogram` requires `unit`; `test_name` requires both `unit` and `subprogram`; `cba` accepts no scoping parameters

**`view_report`** (vcastqt only)
Display a report in the GUI.

- Parameters: `env` (string, required), `report_type` (string, required, one of `test_case_data|execution_results|full|management|aggregate_coverage|metrics|cba`); `unit` (string, optional); `subprogram` (string, optional); `test_name` (string, optional)

**`save_report`** (vcastqt only)
Save a report to file.

- Parameters: `env` (string, required), `report_type` (string, required), `output_path` (string, required), `format` (string, optional, default `html`, one of `html` or `text`)

### Configuration

**`set_vectorcast_option`**

Set a VectorCAST configuration option.

- Parameters: `option` (string, required), `value` (string, optional), `language` (string, optional, default `c`)
- `language` selects the config file written: `c` -> `CCAST_.CFG`, `ada` -> `ADACAST_.CFG`. Unlike the `-e <env>` commands, `option` has no environment to take the language from, so an Ada project must pass `ada` or the option lands in a C config the Ada environment never reads. Ignored by the vcastqt backend, whose session already knows its environment.
- Backend: both

**`get_vectorcast_options`**

List all available options and allowed values.

- Parameters: none
- Backend: both

**`set_report_format`**

Set the report output format (`HTML` or `TEXT`).

- Parameters: `format` (string, required), `language` (string, optional, default `c`)
- `language` behaves as for `set_vectorcast_option`.
- Backend: both

> Compiler selection is handled by `environment_builder` (action `set_compiler`), not a standalone tool; its `list_templates` action lists the valid C/C++ template tags.

### Automated Testing and Regression

**`automatic_test_generation`**

Launch ATG to auto-generate tests for maximum code coverage.

- Parameters: `env` (string, required), `output_file` (string, optional), `unit` (string, optional), `subprogram` (string, optional), `complement_coverage` (bool, optional, clicast only), `project` (string, optional, clicast only)
- Backend: both
- `complement_coverage` generates tests only for code the existing, already executed tests do not cover. With `project` (the environment's VectorCAST/Manage project, `.vcm`), the project's aggregate coverage decides what is uncovered. Both need VectorCAST 2026 SP3 or later.
- Note: Not for requirements-driven testing. Use the Reqs2x server for that.

**`tools_regression_test`**

Generate regression testing scripts for CI/CD.

- Parameters: `env` (string, required), `output_dir` (string, optional)
- Backend: both

### Requirements Gateway (clicast only)

**`requirements_gateway`**

Drive the VectorCAST Requirements Gateway (RGW): sync requirements and test results between an environment and an external requirements tool (Codebeamer, Polarion, Jama, DOORS, CSV). It does not write requirement/traceability content; for that, use the Reqs2x `write_requirements` / `generate_traceability_matrix` tools.

- Parameters: `action` (string, required, one of `configure|set_options|import|link|export|report`); `subsystem`, `repository_path`, `options`, `env`, `working_dir`, `unit`, `subprogram`, `test_name`, `requirement_key`, `report_query`, `report_from`, `report_to`, `credentials_file` (all optional, per-action)
- Note: `working_dir` (absolute path to the env workspace with `CCAST_.CFG`) is required for `configure`, `set_options`, `import`, `export`, `report`. Call `requirements_gateway_guidance` first for connector option keys and argument rules.
- Backend: clicast

**`requirements_gateway_guidance`**

Read-only RGW reference: workflow, per-action argument rules, credential handling, report date format, and connector-specific option keys.

- Parameters: `subsystem` (string, optional, e.g. `csv|codebeamer|polarion|jama|doors`)
- Backend: clicast

### Manage Projects

`env` on these tools is the environment's name in the project (e.g. `TUTORIAL_C`), not a path. An environment can belong to several test suites: naming it alone acts on it in all of them, naming its test suite as well acts on that one only. With the vcastqt backend the GUI carries the actions out; an action the GUI does not support yet is refused, and the clicast backend returns the `manage` command for it instead.

Actions that delete or overwrite part of your project ask for your confirmation first:

- deleting the project, suites, compilers or environments;
- reimporting tests from the original environments, or applying a build environment's test changes;
- replacing a system test configuration with a template;
- putting instrumentation into your sources permanently, or never again.

Deleting an environment removes it from every test suite that contains it; removing it from one test suite keeps it in the others.

System testing (VectorCAST/QA): the agent can add a Cover environment to a Manage project. The project then builds your application with coverage, runs each of your system tests, and records each test's pass/fail and coverage; after a source change it reruns only the tests the change affects. You provide the build command and how to run each test. In the usual setup your sources are instrumented only while the project builds.

**`manage_project`**

Set up, change, build, run and read a VectorCAST/Manage (.vcm) project: compilers, test suites, groups and environments, settings, builds and executions, system tests, status and reports, and imported results.

- Parameters: `action` (string, required, one of `create|add_compiler|import_environment|set_coverage_type|set_config|set_base_dir|set_process_environment|set_workspace|apply_instrumentation|set_system_test_template|add|remove|delete|delete_all|rename|duplicate|set_enabled|migrate_to_workspace|reimport|apply_changes|import_result|remove_imported_result|set_imported_result_enabled|build|execute|build_execute|clean|refresh|clicast_args|execute_system_tests|status|report|system_tests_status|change_impact_report|file_list_report|list|list_data_sources|build_directory|list_system_test_templates|export_result`); `project` (required), plus optional `level`, `env`, `group`, `ignore_levels`, `name`, `value`, `path`, `arguments`, `build`, `report`, `import_options`, `system_tests`, `user_decisions`
- Backend: clicast, vcastqt

**`manage_project_guidance`**

Read-only reference for Manage projects: tree model, per-action argument rules, traps, and examples.

- Parameters: none
- Backend: clicast, vcastqt

### vcastqt Session Management

**`open_environment`**

Open a `.vce` environment. Parameters: `path` (string, required).

**`close_environment`**

Close the current environment. No parameters.

**`set_working_directory`**

Set working directory for new environments. Parameters: `path` (string, required).

**`quit_vcastqt`**

Exit vcastqt entirely. No parameters. Use with caution.

## Reqs2x Server Tools

**`requirements_generation_guidance`**

Returns step-by-step guidance for generating requirements from code.

- Parameters: `env_path` (string, required): absolute path to VectorCAST environment

**`test_generation_guidance`**

Returns step-by-step guidance for requirements-driven test generation.

- Parameters: `env_path` (string, required), `requirements_path` (string, required)

**`test_editing_guidance`**

Returns step-by-step guidance for editing existing `.tst` files.

- Parameters: `env_path` (string, required), `tst_path` (string, required)

**`read_requirements`**

Load requirements from a file.

- Parameters: `source_path` (string, required, absolute path); `source_format` (string, optional, one of `json|csv|excel|rgw`); the selectors `req`, `unit`, `subprogram` (strings, optional) and `fixed_string` (bool, optional, default false); `env_path` (string, optional, absolute path)
- Returns: list of requirements with key, id, title, description, unit, function, lines

**Selecting requirements.** `read_requirements`, `generate_traceability_matrix` and `find_untested_functions` accept the same selectors as the reqs2x command lines (`--req`, `--unit`, `--subprogram`, `--fixed-string-match`), which follow `clicast -u <unit> -s <subprogram>`:

- Each selector is a `;`-separated list. Values within one selector are OR'd; different selectors are AND'd, so `unit="manager"` with `subprogram="Place_Order;Clear_Table"` selects the two manager requirements traced to those functions.
- Every value is a regular expression that must match the **whole** name. `unit="manag"` selects nothing; write `unit="manag.*"` for a prefix, or pass `fixed_string=true` to match the values literally.
- `req` matches requirement keys; `unit` and `subprogram` match the unit and function a requirement is currently traced to, so an untraced requirement never satisfies them.
- Unit and function names are compared by the environment's language rules when the tool has an environment (Ada is case-insensitive). `read_requirements` has none by default, so pass `env_path` alongside `unit`/`subprogram` for an Ada environment; without it the names are compared verbatim.
- A malformed expression is rejected before any file is read.

**`write_requirements`**

Save requirements to a file.

- Parameters: `output_path` (string, required); the requirements, given **one of** two ways: `requirements` (list of requirement objects; one carrying `original_key` makes the whole call fail) or `source_path` (string, absolute path of a requirements file or RGW directory, read as `read_requirements` reads it), with `source_format` and the `req` selector (optional); `output_format` (string, required, one of `json|csv|excel|rgw`); `user_approved_keys` (list of strings, optional); `only_traceability` (bool, optional, default false); `env_path` (string, required when a requirement names a function)
- **Requirements that already exist in a file** are passed as `source_path`: the server reads them itself, so their text does not travel through the AI's conversation twice. Registering the keys of `requirements.csv` in a new RGW repository, for example, is one call with `source_path` set to that file, `output_format="rgw"` and a new `output_path`. The write flow below applies the same way.
- **The write flow** is described under [Your requirements source is read-only](#your-requirements-source-is-read-only): a fresh path is written freely; an externally connected RGW and any payload carrying `original_key` are refused outright; additions and changes to a local source are refused until you named them in `user_approved_keys`, then merged.
- Returns: output path, format, total requirements now at the target; in `only_traceability` mode also `traceability_written` and `traceability_skipped`; for a merge into an existing target also `requirements_added` and `requirements_changed`
- **`env_path`**: the environment the tests will be imported into. Every requirement that names a function is checked against it: the unit and function must be one of the environment's testable functions (Ada names match in any case and are stored as the environment spells them), or nothing is written. A unit alone, such as a CSV's Module column, is not checked. With `output_format="rgw"`, after the write the environment's `VCAST_REPOSITORY` option names the repository, so imported tests keep their requirement links (see [Register requirements before importing linked tests](#register-requirements-before-importing-linked-tests)). An environment that already points at a different repository is refused, naming both paths.
- **Updating traceability in an RGW without touching anything else.** `output_format="rgw"` normally re-initialises the repository as a CSV gateway. With `only_traceability=true` it instead merges the unit/function/lines of the given requirements into the existing `requirements_gateway/traceability.json` by key: every other requirement keeps its entry, `requirements.json` and the gateway configuration are not modified, and no origin marker is written. Use it, with `env_path`, to persist traceability an agent worked out by hand, including into a repository connected to Codebeamer, Polarion or another external tool. Requirements without both unit and function are skipped and counted; a key the repository does not contain is an error, as is an `output_path` that is not an RGW repository.

**`decompose_requirements`**

Decompose complex requirements into atomic ones.

- Parameters: `requirements` (string or list, required, text blob or structured requirements); `function_name` (string, optional)
- Returns: list of decomposed requirements with traceability info

**`trace_requirements_to_code`**

Map requirements to implementing functions.

- Parameters: `env_path` (string, required), `requirements` (string, list of strings, or list of structured requirements, required), `known_unit` (string, optional)
- Returns: list of traced requirements with unit and function

**`generate_traceability_matrix`**

Generate a traceability matrix.

- Parameters: `env_path` (string, required), `source_path` (string, required), `output_format` (string, optional, default `excel`, one of `excel|csv|json|rgw`); `source_format` (string, optional); `output_path` (string, optional); the selectors `req`, `unit`, `subprogram`, `fixed_string` (optional, see `read_requirements`); `only_untraced` (bool, optional, default true); `manual_traces` (list of `{key, unit, function}`, optional)
- Returns: output path, format, environment name, totals, `selected_requirements` (how many the selectors matched) and `traced_this_run` (how many were sent to the model)
- Only requirements that lack a unit or a function are sent to the model. When every selected requirement already carries both, the tool needs no model at all and runs on any host, sampling or not: this is how an already-traced CSV, Excel or JSON source becomes a new RGW repository or a matrix file, with the names normalised against the environment. Set `only_untraced=false` to re-trace everything.
- With selectors, only the matching requirements are traced. The exported file still contains every requirement of the source, the unselected ones with whatever traceability the source already had. Selectors that match nothing are an error, so a mistyped expression cannot rewrite the output unchanged.
- With `output_format="rgw"`, an `output_path` equal to the source repository merges the newly traced locations into `requirements_gateway/traceability.json`; every other requirement, and one whose trace failed, keeps what was stored. A new `output_path` creates a repository and points the environment at it, refused when the environment already points at another repository. Any other existing repository is refused: the tool never re-initialises a repository it did not just create.
- An existing `excel`, `csv` or `json` file, the source included, is refused rather than replaced.
- Without a model, the tool returns a recipe for tracing by hand that ends in a second call with `manual_traces`: the unit and function the agent found for each requirement it traced. They are written as the model's would be, with the same refusals and the same merge. Only requirements the call traces are taken, and each unit and function must be a testable function of the environment (Ada names match in any case).

**`find_untested_functions`**

Find testable functions with no test coverage.

- Parameters: `env_path` (string, required); provide **one of**: `tst_content` (string or list of strings) or `tst_paths` (list of file paths); the selectors `unit`, `subprogram`, `fixed_string` (optional, see `read_requirements`)
- Returns: untested functions, total testable, total covered. With selectors, only the matching testable functions are considered and the totals describe that selection.

**`get_testable_functions`**

List all testable functions in an environment.

- Parameters: `env_path` (string, required)
- Returns: list of (unit_name, function_name, source_file)

**`build_code_context`**

Extract minimal C/C++ code context for a function.

- Parameters: `env_path` (string, required), `function_name` (string, required), `focus_lines` (list of ints, optional), `blackbox` (bool, optional)
- Returns: code context, function name, unit name, whether LLM fallback was used

**`get_statement_groups`**

Split a function into executable statement groups.

- Parameters: `env_path` (string, required), `function_name` (string, required)
- Returns: list of groups, each with line_numbers, execution path, symbols, source lines

**`get_allowed_test_identifiers`**

List the `.tst` identifiers a function's test cases may use, with the values each accepts, the notes that apply to the function, and the function's call tree with each callee's stubbing status.

- Parameters: `env_path` (string, required), `function_name` (string, required; a base name, an overloaded name with its signature, or a fully qualified name)
- Returns: `function_name` (resolved), `unit_name`, `identifiers` (list of strings, one per identifier, format below), `notes` (list of strings; empty when nothing in the list needs explaining), `call_tree` (string; the core's call tree for the function with each callee labelled "Always stubbed", "Always stubbed, TEST.STUB rejected", "Unstubbed by default" or "Cannot be stubbed", the labels defined beneath the tree; empty when the function calls nothing)


## Docs Server Tools

**`vectorcast_docs_query`**

Search VectorCAST C++ User Guide documentation.

- Parameters: `query` (string, required), `limit` (int, optional, default 5), `kind` (string, optional, one of `option`, `command`, `page`): restricts the results to one document type, where `page` is a whole guide page and `option` and `command` are the individually indexed entries.
- Returns: list of `{content, source}` objects. Cite the `source` field when referencing results.
- The corpus also holds a document per option and per command from the Utilities guide (vcshell, vcdb, vcutil) and one per `CCAST_.CFG` option, so a query such as `'vcdb --needabspath'` or `'clicast option VCAST_CUSTOM_REPORT_FORMAT'` returns the single entry rather than the page it sits on.
