<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/dark/icon.svg"/>
    <img src="assets/readme/light/icon.svg" alt="Buge App Manager Icon" width="150"/>
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/dark/title.svg"/>
    <img src="assets/readme/light/title.svg" alt="Buge App Manager" width="520"/>
  </picture>
</p>

**A fullscreen terminal AI coding agent with multi-provider reasoning, layered security, persistent conversations, and a first-class workspace toolchain.**

ZynoxCode runs in your terminal as a full-screen, mouse-friendly coding agent. It can inspect the workspace, write and edit code, execute commands with approval controls, debug, test, call shell tooling, read repository skills, and keep named conversations on disk. It connects to OpenAI, Anthropic, DeepSeek, Google Gemini, and Grok.

---

## Table of Contents

- [Highlights](#highlights)
- [Requirements](#requirements)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Providers](#providers)
- [Fullscreen Interface](#fullscreen-interface)
- [Keyboard and Mouse](#keyboard-and-mouse)
- [Interactive Commands](#interactive-commands)
- [CLI Reference](#cli-reference)
- [Agent Tools](#agent-tools)
- [Streaming, Thinking, and File Previews](#streaming-thinking-and-file-previews)
- [Tool Confirmation and Safety](#tool-confirmation-and-safety)
- [Conversation Storage](#conversation-storage)
- [Skills](#skills)
- [Settings Page](#settings-page)
- [Configuration](#configuration)
- [How It Works](#how-it-works)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Security Notes](#security-notes)
- [Contributing](#contributing)
- [License](#license)

---

## Highlights

- **Fullscreen terminal UI** — alternate-screen chat interface with header controls, scrollable transcript, message input, status bar, modal dialogs, and command palette.
- **Mouse and keyboard driven** — clickable header pills, clickable modals and buttons, wheel scrolling, drag-to-scroll transcript, draggable scrollbar, and keyboard shortcuts.
- **Streaming step-by-step execution** — reasoning, assistant text, tool calls, results, and unified diff previews stream live. Files are shown one by one with live labels such as `Writing path...`, `Editing path...`, `Reading path...`, and `Running command...`.
- **Multi-provider API support** — OpenAI, Anthropic, DeepSeek, Google Gemini, Grok (xAI), plus configurable base URLs for compatible gateways.
- **Staged thinking** — a dedicated thinking phase runs before every response and after each tool phase, streaming private reasoning into collapsible Thinking blocks for every provider and model.
- **File change previews** — unified diffs with additions, deletions, hunk headers, collapsed inline previews, and click-to-expand details.
- **Tool action approval** — shell commands and file writes, edits, moves, and deletions require approval by default, with `No`, `Yes`, session-scoped `Always Allow`, and dangerous-command blocking.
- **Persistent conversations** — automatic saving with AI-generated titles from the first user message, restore, switch, and delete from the UI.
- **Skills support** — discovers `SKILL.md` files, exposes a `load_skill` tool, and lets the agent read skill instructions on demand.
- **Settings page** — clickable rows for provider, model, thinking, approvals, workspace, conversations, API keys, skills, tools, system info, and configuration.
- **Workspace sandbox** — file tools stay inside the workspace by default, skill directories are read-only, and symlink escapes are blocked with realpath checks.
- **Portable installation** — local `npm install` installs `zynoxcode` and `zx` launchers into a writable PATH directory; works on Termux without `/usr/bin/env`.

---

## Requirements

- **Node.js 18 or newer**
- **npm**
- A TTY for the fullscreen interface (the CLI falls back to line-based output for non-TTY usage and `-p` mode)
- An API key for at least one supported provider

---

## Installation

### npm

```bash
npm install zynoxcode
zynoxcode
```

The package runs a `postinstall` step that writes `zynoxcode` and `zx` launchers into the first writable PATH directory it finds, preferring:

1. `~/.local/bin`
2. `~/.npm-global/bin`
3. `~/bin`
4. Another writable directory on `PATH`
5. `~/.local/bin` (created if no writable PATH directory is found)

On Windows, launchers are written as `.cmd` files into the npm AppData directory or another writable PATH directory.

The launchers call the portable shell wrapper at `bin/zynoxcode`, which resolves the real package location and executes `dist/cli.js` with Node.

### Global install

```bash
npm install -g zynoxcode
zynoxcode
```

### Without installing

```bash
npx zynoxcode
```

### From source

```bash
git clone https://github.com/BugeStudioTeam/ZynoxCode.git
cd ZynoxCode
npm install
npm run build
npm link
```

### Install script disabled?

If npm install scripts are disabled on your system:

```bash
npm install zynoxcode --allow-scripts=zynoxcode
```

Or use one of:

```bash
npm install -g zynoxcode
npx zynoxcode
```

### Termux

The `bin/zynoxcode` launcher is a portable shell wrapper and does not depend on `/usr/bin/env`, so it runs on Termux even without `termux-exec`. Node.js is resolved from `PATH`, then `$PREFIX/bin/node`, standard Termux paths, and common Unix locations.

---

## Quick Start

Set an API key using environment variables:

```bash
export OPENAI_API_KEY="your-key"
```

Start the fullscreen agent:

```bash
zynoxcode
```

Or use the short alias:

```bash
zx
```

Run one prompt and exit:

```bash
zynoxcode -p "Explain the project structure"
```

Select a provider and model:

```bash
zynoxcode --provider deepseek --model deepseek-chat
```

Change the workspace:

```bash
zynoxcode --cwd /path/to/project
```

Auto-approve file changes and shell commands for a run:

```bash
zynoxcode --yolo
```

---

## Providers

| Provider | ID | Environment variables | Default model | Suggested models |
| --- | --- | --- | --- | --- |
| OpenAI | `openai` | `OPENAI_API_KEY` | `gpt-4o` | `gpt-4o`, `gpt-4o-mini`, `gpt-4.1`, `gpt-4.1-mini`, `o4-mini`, `o3` |
| Anthropic | `anthropic` | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` | `claude-sonnet-4-20250514`, `claude-opus-4-20250514`, `claude-3-7-sonnet-latest`, `claude-3-5-sonnet-latest`, `claude-3-5-haiku-latest` |
| DeepSeek | `deepseek` | `DEEPSEEK_API_KEY` | `deepseek-chat` | `deepseek-chat`, `deepseek-reasoner` |
| Google Gemini | `google` | `GEMINI_API_KEY`, `GOOGLE_API_KEY` | `gemini-2.0-flash` | `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash` |
| Grok (xAI) | `grok` | `XAI_API_KEY`, `GROK_API_KEY` | `grok-3` | `grok-3`, `grok-3-mini`, `grok-2-1212` |

Keys can also be saved from the UI:

```text
/key openai sk-...
/provider anthropic
/model claude-sonnet-4-20250514
```

Saved keys are written to `~/.zynoxcode/config.json` with mode `600`. Environment variables are used when no saved key exists for that provider.

Custom endpoints can be configured through `baseUrls` in the config file for OpenAI-compatible proxies and gateways.

---

## Fullscreen Interface

When started in a TTY, ZynoxCode opens on the terminal alternate screen.

### Layout

- **Header bar** — brand label, provider picker, model picker, approval mode, thinking toggle, settings, help, and new chat.
- **Workspace and chat row** — current workspace, current conversation title, and clickable chat history tag.
- **Transcript** — scrollable chat with styled user, assistant, thinking, tool, and system blocks, plus a scrollbar on the right.
- **Message box** — prompt input with cursor editing, horizontal scrolling for long input, and multiline-safe rendering.
- **Status bar** — live spinner and tool progress labels, key warnings, and contextual hints.

### Modal dialogs

The interface uses centered modal dialogs with clickable rows and buttons:

- Provider picker
- Model picker
- Settings page
- Help
- Tools reference
- Skills browser and skill content viewer
- Conversation history
- API keys
- Configuration
- System information
- About
- Tool action confirmation for file changes and shell commands

### Command palette

Type `/` to open the command palette above the input box. Use `Up`/`Down` to navigate, `Tab` to complete, `Enter` to run, or click any row. The palette filters as you type.

### Slash commands

Slash commands also work directly with arguments, for example:

```text
/provider google
/model gemini-2.5-pro
/key deepseek sk-...
/cwd src
```

Run `/help` inside the app for a complete in-app reference.

---

## Keyboard and Mouse

### Keyboard

| Key | Action |
| --- | --- |
| `Enter` | Send message or run command |
| `Tab` | Complete selected slash command |
| `Up` / `Down` | Prompt history or menu navigation |
| `Left` / `Right` | Move input cursor |
| `Home` / `End` | Move to start or end of input |
| `PageUp` / `PageDown` | Scroll the conversation |
| `Esc` | Cancel request, clear input, or close modal |
| `Ctrl+C` | Cancel request, clear input, or exit |
| `Ctrl+A` / `Ctrl+E` | Move cursor to start or end |
| `Ctrl+U` / `Ctrl+K` | Delete before or after cursor |
| `Ctrl+W` | Delete previous word |
| `y` / `n` / `a` | Answer command confirmation: Yes / No / Always Allow |
| `Left` / `Right` in confirm dialog | Cycle No, Yes, Always Allow |

In option modals use `Up`/`Down` to move, `Enter` to select, `Home`/`End` to jump, and `Esc` to close. In text modals use `Up`/`Down` or `PageUp`/`PageDown` to scroll and `Esc` to close.

### Mouse

| Action | Result |
| --- | --- |
| Click header pill | Provider, model, auto-approve, thinking, settings, help, new chat |
| Click chat title tag | Open saved conversations |
| Click conversation row | Load saved conversation |
| Click modal rows and buttons | Select, toggle, confirm, close |
| Click outside text/options modal | Close modal |
| Click tool or thinking entry | Expand or collapse details |
| Mouse wheel | Scroll transcript or modal content |
| Drag transcript | Slide conversation up and down |
| Drag scrollbar | Jump and slide through transcript |
| Click a slash command row | Run that command |

### Status hints

The status bar shows a spinner and live labels while working, for example:

```text
Thinking with DeepSeek...
Thinking...
Responding with DeepSeek...
Writing src/app.ts...
Editing README.md...
Running npm test...
```

---

## Interactive Commands

| Command | Description |
| --- | --- |
| `/help` | Show help, key bindings, mouse controls, skills, and settings |
| `/provider` | Open provider picker or show provider status |
| `/provider <name>` | Switch provider |
| `/model` | Open model picker |
| `/model <name>` | Set model for current provider |
| `/models` | Open model picker for current provider |
| `/key` | Show API key status for all providers |
| `/key <provider>` | Show provider key details and key page |
| `/key <provider> <api_key>` | Save an API key |
| `/config` | Show active configuration |
| `/settings` | Open the settings page |
| `/new` | Start a new conversation |
| `/clear` | Alias for starting a new conversation |
| `/chats` | Open saved conversation history |
| `/sys` | Show system information |
| `/tools` | List agent tools |
| `/skills` | Browse, inspect, and reload skills |
| `/cwd` | Show workspace |
| `/cwd <path>` | Change workspace and reload skills |
| `/auto` | Toggle persisted tool auto-approval |
| `/think` | Toggle staged thinking and Thinking display |
| `/logo` | Reprint the banner in the transcript |
| `/version` | Show version and links |
| `/exit`, `/quit` | Exit |

`/key <provider> <api_key>` entries are not stored in prompt history.

---

## CLI Reference

```text
zynoxcode [options] [prompt]

-p, --prompt <text>      Run a single prompt and exit
--provider <name>        Provider: openai, anthropic, deepseek, google, grok
-m, --model <name>       Model name for the selected provider
--cwd <path>             Workspace directory (defaults to current directory)
--yolo                   Auto-approve tool actions (file changes and shell commands)
--yes                    Alias for --yolo
-v, --version            Print version
-h, --help               Print help
```

Positional arguments are treated as a single prompt when `-p` is not provided.

Examples:

```bash
# One-shot request with a specific workspace
zynoxcode -p "Run the test suite and fix failures" --cwd ./app

# Use DeepSeek reasoner
zynoxcode --provider deepseek --model deepseek-reasoner

# Start a session with auto-approved commands
zynoxcode --yolo --provider anthropic

# Print version (resolved dynamically from package-lock.json / package.json)
zynoxcode --version
```

### Non-TTY mode

When stdin or stdout is not a TTY, or when `-p` is used, ZynoxCode falls back to a line-based interface. Output includes streaming results, thinking blocks, and file diff previews, making it suitable for scripts and pipes. Interactive commands can be piped:

```bash
printf '/sys\n/exit\n' | zynoxcode
```

### Version detection

The displayed version is resolved at runtime rather than hardcoded. ZynoxCode finds the package root by locating the `package.json` with `"name": "zynoxcode"`, then reads:

1. `package-lock.json` — `packages[""].version`, then top-level `version`
2. `package.json` — `version` (used when lock files are not shipped in npm packages)

---

## Agent Tools

| Tool | Description |
| --- | --- |
| `read_file` | Read a file, optionally restricted to a 1-indexed line range |
| `write_file` | Create or overwrite a file and create parent directories |
| `edit_file` | Replace exact text; fails if not found or ambiguous |
| `delete_path` | Delete a file or directory |
| `move_path` | Move or rename a file or directory |
| `create_directory` | Create a directory and missing parents |
| `list_files` | List workspace files, optionally recursively |
| `find_files` | Find files by glob pattern such as `*.ts` or `src/**/*.json` |
| `search_files` | Search file contents with a regular expression |
| `load_skill` | Load the full instructions of an available skill by name |
| `run_command` | Execute a shell command in the workspace and capture output |
| `system_info` | Report platform, kernel, architecture, CPU, memory, shell, Node, workspace, and git branch |

Tool arguments are validated as JSON. Tool outputs are truncated to a safe size for the model context, and transcript previews are rendered separately. File-changing tools and `run_command` require confirmation unless auto-approval is enabled. `edit_file` performs literal string replacement, so replacement text containing `$` sequences is written exactly as provided.

---

## Streaming, Thinking, and File Previews

### Streaming responses

- OpenAI-compatible providers use `stream: true` with SSE (`chat/completions`).
- Anthropic uses SSE `messages` streaming, including thinking deltas, signatures, and partial tool JSON.
- Google Gemini uses `:streamGenerateContent?alt=sse`.
- Providers that ignore streaming and return JSON are supported through automatic fallback.

Thinking, text, and tool steps stream into the UI as they arrive. Each tool call executes and displays its result before the next tool starts.

### Thinking blocks

When thinking is enabled, ZynoxCode runs a dedicated **thinking stage before every response and after each tool phase**:

1. Before the main model call, the agent sends the current conversation and tool state to a separate internal reasoning stage with tools disabled.
2. The reasoning stage streams concise private planning text into a collapsed Thinking block.
3. The completed stage reasoning is attached to the main request as a private plan for that step, then the main response streams assistant text and tool calls.
4. After tool results are collected, the next loop iteration runs another thinking stage before the next output or tool call.

This works for every provider and model, including models without native reasoning support.

Thinking blocks are compact and collapsed by default:

```text
✻ Thinking ▸ · 120 chars · click to expand
```

Click the block to expand the full reasoning in gray italic text. Click again to collapse it. Each stage gets its own Thinking block, so long multi-step tasks show reasoning before every response and after each tool phase.

The thinking stage uses the provider's non-thinking mode to avoid duplicate reasoning; the main response is also requested without native thinking so only the staged reasoning is displayed. The provider layer still supports native reasoning fields, signed Anthropic thinking blocks, and Gemini thought signatures when used directly.

Toggle thinking with `/think`, the `think` header pill, or the `thinking` config field. When thinking is off, no thinking stage runs and no Thinking blocks are shown.

### File change previews

File-changing tools generate unified diffs:

- `write_file` — shows `create` or `modify` diff.
- `edit_file` — shows modified diff.
- `delete_path` — shows deleted file lines for text files.

Preview headers include the path and line counts:

```text
± src/app.ts  +1 -1
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,2 +1,2 @@
-old line
+new line
 keep me
```

In the fullscreen UI, previews are shown inline with up to 12 diff lines. Click the tool entry to expand or collapse the full diff. Diffs are truncated at 300 lines for storage and preview.

---

## Tool Confirmation and Safety

Tool actions that modify the workspace or execute shell commands require approval by default:

| Tool | Confirmation prompt |
| --- | --- |
| `write_file` | `Write file: path (+additions -deletions)` |
| `edit_file` | `Edit file: path (+additions -deletions)` |
| `delete_path` | `Delete file: path`, `Delete directory: path`, or `Delete directory recursively: path` |
| `move_path` | `Move: source -> destination` |
| `run_command` | `Run command: command` |

Read-only tools (`read_file`, `list_files`, `find_files`, `search_files`, `load_skill`, `system_info`) do not require confirmation.

Every confirmation dialog offers three options:

- `No` — reject the action.
- `Yes` — allow this action once.
- `Always Allow` — allow tool actions for the current conversation only.

`Always Allow` is session-scoped:

- It is not written to the config file.
- The header shows `auto:session` while active.
- It resets on `/new`, `/clear`, the `new chat` pill, loading another conversation, or starting a new session.

Persistent auto-approval for all tool actions is available through:

- `/auto`
- The `auto` header pill
- `--yolo` / `--yes`
- `autoApprove: true` in the config file

Dangerous command patterns are blocked by a safety policy even when auto-approval is enabled, including:

- `rm -rf /`, `rm -rf /*`, and home-directory wipes
- `mkfs`
- `dd ... of=/dev/...`
- Fork bombs
- `shutdown`, `reboot`, `poweroff`
- Windows format and recursive delete patterns

File tools are restricted to the real path of the workspace by default:

- Read operations may also access skill directories, which are read-only.
- Write, edit, move, delete, and directory creation inside skill directories are denied.
- Symlinks are resolved with realpath checks; links that escape the workspace or skill roots are rejected, including dangling symlinks and writes through symlinked directories.
- Symlinks that stay inside the workspace remain usable.
- Set `allowOutsideWorkspace: true` only when you intentionally want unrestricted file access.

---

## Conversation Storage

Conversations are saved automatically as JSON files under:

```text
~/.zynoxcode/conversations/
```

Each record stores:

- `id`, `title`, timestamps
- selected provider and model
- workspace path
- full message history
- transcript blocks, including thinking, tool metadata, tool output, and diff previews

### AI-generated titles

When the first message is submitted, ZynoxCode asks the current provider for a short English title (2 to 6 words) using a non-thinking request. If title generation fails, a truncated version of the first message is used.

The current title appears in the workspace row and updates after naming.

### Managing conversations

- **New chat** — click the `new chat` header pill, run `/new`, or run `/clear`.
- **Open history** — click the chat title tag, run `/chats`, or open `/settings` → `Conversations`.
- **Restore** — select a conversation to restore messages, thinking blocks, tool output, file previews, provider, model, and workspace.
- **Delete** — use `Delete Current Conversation` in the chat history modal.
- A new session starts with a fresh conversation; older conversations remain available in history.

---

## Skills

ZynoxCode discovers skill files at startup and after workspace changes.

### Skill locations

- `<workspace>/.zynoxcode/skills`
- `<workspace>/.agents/skills`
- `~/.zynoxcode/skills`
- `~/.agents/skills`
- `~/.config/zynoxcode/skills`

A skill can be a directory containing `SKILL.md`, or a single `.md` file placed directly in a skill directory.

### Skill format

```markdown
---
name: my-skill
description: When and how to use this skill
---

# My Skill

Follow these instructions step by step.

Referenced files inside the skill directory can be read by the agent.
```

Frontmatter supports folded or literal multiline values (`>` and `|`). If `name` is missing, the directory or file name is used. If `description` is missing, the first non-heading paragraph is used.

### How skills are used

- Installed skills are listed in the agent system prompt with names, descriptions, and file paths.
- The agent calls the `load_skill` tool to read a full `SKILL.md` and follows its instructions.
- Skill directories are added as read-only file roots so referenced assets can be read but never written, edited, or deleted.
- Use `/skills` or `/settings` → `Skills` to browse skills, inspect content, and reload after adding files.

---

## Settings Page

Open the settings page with `/settings` or the `settings` header pill.

| Setting | Behavior |
| --- | --- |
| Provider | Opens provider picker |
| Model | Opens model picker |
| Thinking | Toggles staged thinking and Thinking display; returns to settings |
| Auto-approve tools | Toggles persisted `autoApprove`; returns to settings |
| Session Always Allow | Toggles session-only tool approval; returns to settings |
| Workspace | Shows workspace and how to change it |
| Conversations | Opens saved conversation history |
| API Keys | Shows key status, env vars, and provider key pages |
| Skills | Opens skills browser and reload |
| Tools | Opens tools reference |
| System Information | Shows OS, CPU, memory, shell, Node, workspace, git branch |
| Configuration | Shows active config summary |
| About | Shows app version, developer, repository, controls |

---

## Configuration

Configuration file:

```text
~/.zynoxcode/config.json
```

Default structure:

```json
{
  "provider": null,
  "models": {},
  "apiKeys": {},
  "baseUrls": {},
  "autoApprove": false,
  "allowOutsideWorkspace": false,
  "thinking": true
}
```

| Field | Description |
| --- | --- |
| `provider` | Default provider ID: `openai`, `anthropic`, `deepseek`, `google`, or `grok` |
| `models` | Per-provider model overrides |
| `apiKeys` | Saved provider API keys (prefer environment variables when possible) |
| `baseUrls` | Per-provider custom API base URLs |
| `autoApprove` | Persisted auto-approval for tool actions (file changes and shell commands) |
| `allowOutsideWorkspace` | Allow file tools to access paths outside the workspace |
| `thinking` | Enable the staged thinking phase before every response and tool phase |

Config files are created with mode `600`. Provider IDs and values are sanitized on load.

Environment variables:

```text
OPENAI_API_KEY
ANTHROPIC_API_KEY
DEEPSEEK_API_KEY
GEMINI_API_KEY / GOOGLE_API_KEY
XAI_API_KEY / GROK_API_KEY
```

Runtime data directories:

```text
~/.zynoxcode/config.json
~/.zynoxcode/conversations/
```

---

## How It Works

```text
User input
   │
   ▼
Fullscreen TUI / line UI / one-shot CLI
   │
   ▼
Agent loop
   ├── Build system prompt (identity, rules, skills, environment)
   ├── Trim context safely (message and character limits)
   ├── Run thinking stage (stream private plan into Thinking block)
   ├── Attach stage reasoning as private plan to main request
   ├── Stream provider response (SSE, JSON fallback)
   ├── Print text and tool calls incrementally
   ├── Execute tools sequentially
   │     ├── File previews via unified diff
   │     ├── Approval dialog for shell commands
   │     └── Skills loaded through load_skill
   └── Repeat until final answer or step limit
```

Key components:

- **Agent loop** — runs without a fixed step limit until the model returns a final answer, the request is cancelled, or an error occurs.
- **Context management** — keeps up to 80 messages and 240,000 characters while trimming complete older turns; the latest user turn is never dropped. If the current turn is still too large, tool outputs and oversized content are compacted while preserving message structure.
- **Providers** — normalized message/tool/reply layer for OpenAI-compatible, Anthropic, and Google APIs with streaming and JSON fallback.
- **Tools** — workspace-scoped file, search, skill, shell, and system tools; file outputs include previews.
- **TUI** — cell-grid renderer supporting wide characters, styled spans, overlays, hit regions, mouse parsing, and responsive resize.
- **Persistence** — atomic JSON writes for conversations and config; launcher scripts for npm installs.
- **Versioning** — runtime detection from `package-lock.json` with `package.json` fallback.

---

## Development

```bash
npm install
npm run build
npm run dev
npm start
npm pack --dry-run
```

| Script | Purpose |
| --- | --- |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run dev` | Build and launch the CLI |
| `npm start` | Run `dist/cli.js` |
| `npm run prepare` | Build before local installs and git dependencies |
| `npm run prepublishOnly` | Build before publishing |
| `postinstall` | Install local command launchers |
| `preuninstall` | Remove owned command launchers |

Build artifacts are written to `dist/`. The published package includes `bin/`, `dist/`, `scripts/`, `README.md`, `LICENSE`, and `package.json`.

Manual verification examples:

```bash
node dist/cli.js --version
node dist/cli.js --help
printf '/sys\n/exit\n' | node dist/cli.js
node dist/cli.js -p "Summarize this repository"
```

---

## Troubleshooting

### `zynoxcode: command not found`

A local npm install places launchers in a writable PATH directory. Check:

```bash
echo "$PATH"
ls -l ~/.local/bin/zynoxcode
```

If the launcher directory is not on your PATH, add it:

```bash
export PATH="$HOME/.local/bin:$PATH"
```

Alternatives:

```bash
npm install -g zynoxcode
npx zynoxcode
```

### Install scripts are blocked

```bash
npm install zynoxcode --allow-scripts=zynoxcode
```

Or use `npx zynoxcode` / a global install.

### `/usr/bin/env: bad interpreter` on Termux

The package launcher already uses `bin/zynoxcode` (a `/bin/sh` wrapper) rather than a `/usr/bin/env` shebang. If an older copy is installed, reinstall or update the package. Installing `termux-exec` also resolves `/usr/bin/env` issues for other Node CLI tools.

### API key not detected

- Set the provider environment variable, for example `OPENAI_API_KEY`.
- Or run `/key <provider> <api_key>` inside the app.
- Check the status with `/key` or `/config`.
- Use `/provider <name>` to switch the active provider.

### Fullscreen UI does not open

The fullscreen TUI requires a TTY on stdin and stdout. In pipes, CI, or non-interactive shells, ZynoxCode uses the line-based interface. Use `-p` for single prompts.

### Version looks outdated

ZynoxCode reads the version at runtime from `package-lock.json` and falls back to `package.json`. If you are running a globally installed copy, reinstall or relink it after updating the package.

### Command blocked by safety policy

Destructive patterns such as filesystem wipes, disk formatting, and shutdown commands are blocked. Run safe, scoped commands instead of modifying the safety policy.

---

## Security Notes

- API keys are stored in `~/.zynoxcode/config.json` with mode `600` when saved from the UI. Prefer environment variables on shared machines.
- Never paste secrets into prompts; the agent is instructed not to expose secrets, but conversation transcripts and tool output may still contain sensitive data if you provide it.
- Review shell commands before approving them. Use `Always Allow` only for trusted conversations and workspaces.
- Skill files instruct the agent. Only install `SKILL.md` files from sources you trust.
- File operations stay inside the real workspace path by default. Skill directories are read-only, and symlink escapes are rejected. Keep `allowOutsideWorkspace` off unless required.
- File writes, edits, moves, deletions, and shell commands require approval unless auto-approval is enabled for the session or configuration.
- Conversations are stored in plain JSON under `~/.zynoxcode/conversations/`; secure or delete them as needed.

---

## Contributing

Contributions are welcome.

1. Fork the repository.
2. Create a focused branch.
3. Keep the code style consistent with the existing TypeScript modules.
4. Run `npm run build` and verify CLI, TUI, and non-TTY behavior.
5. Open a pull request with a clear description of the change.

Report bugs and feature requests at [GitHub Issues](https://github.com/BugeStudioTeam/ZynoxCode/issues).

---

## License

This project is licensed under the **MIT License**.
