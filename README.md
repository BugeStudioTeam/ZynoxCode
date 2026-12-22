# ZynoxCode

ZynoxCode is a terminal AI coding agent built with TypeScript. It provides a full chat interface in your terminal and can work with OpenAI, Anthropic, DeepSeek, Google Gemini, and Grok (xAI) APIs.

- **Developer:** BugeStudioTeam
- **Version:** resolved at runtime from `package-lock.json`, falling back to `package.json`
- **Repository:** https://github.com/BugeStudioTeam/ZynoxCode
- **License:** MIT

## Features

- Fullscreen terminal UI on an alternate screen buffer with adaptive ASCII logo, gradients, markdown rendering, spinner, status bar, and scrollback
- Mouse support: clickable header controls and modal rows/buttons, mouse wheel scrolling, transcript drag scrolling, scrollbar dragging, and click-to-expand tool output
- Keyboard support: prompt history, cursor editing, slash command palette, paged scrolling, and modal navigation
- Streaming responses: thinking, assistant text, tool calls, file previews, and results are streamed and displayed step by step as they happen
- Live tool progress labels such as `Writing path...`, `Editing path...`, `Reading path...`, and `Running command...` while each tool executes
- Thinking and reasoning display: native reasoning for DeepSeek, Anthropic extended thinking, Google Gemini thought summaries, and OpenAI-compatible reasoning fields, shown as compact Thinking blocks that expand on click to gray reasoning text
- File change previews: unified diffs with line counts, additions, deletions, hunk headers, and collapsible full diff view for writes, edits, and deletions
- Shell command confirmation with three choices: No, Yes, and Always Allow for the current conversation
- Skills support: discovers `SKILL.md` files, lists them to the agent, and loads their instructions through the `load_skill` tool
- Settings page with clickable rows for provider, model, thinking, command approval, workspace, conversations, API keys, skills, tools, system information, and configuration
- Conversation storage: chats are saved automatically with messages, thinking blocks, tool output, and file previews, named by AI from the first message
- Multi-provider support: OpenAI, Anthropic, DeepSeek, Google Gemini, Grok (xAI)
- Agentic tool loop with automatic tool execution and result chaining
- Software development and implementation
- Code modification and refactoring
- Text editing and documentation writing
- File and directory operations
- Shell command execution with confirmation and safety checks
- Debugging and troubleshooting
- Testing and verification
- Automation scripting
- Data processing
- Version control workflows
- Deployment and operations commands
- System inspection and environment detection
- Workspace sandbox with configurable overrides
- Configuration stored in `~/.zynoxcode/config.json`
- Single-prompt mode for scripts and CI usage

## Requirements

- Node.js 18 or newer
- npm

## Install

```bash
npm install zynoxcode
zynoxcode
```

A local install runs a postinstall step that places `zynoxcode` and `zx` command launchers in the first writable PATH directory it finds, preferring `~/.local/bin`, `~/.npm-global/bin`, then `~/bin`. The launcher uses the portable shell wrapper at `bin/zynoxcode`, so no global install is required.

Global install is also supported:

```bash
npm install -g zynoxcode
zynoxcode
```

If install scripts are disabled in your npm configuration (for example `ignore-scripts=true`), enable them for this package:

```bash
npm install zynoxcode --allow-scripts=zynoxcode
```

Or run it without a launcher:

```bash
npx zynoxcode
```

From source:

```bash
git clone https://github.com/BugeStudioTeam/ZynoxCode.git
cd ZynoxCode
npm install
npm run build
npm link
```

## Quick Start

Set an API key for one provider:

```bash
export OPENAI_API_KEY="your-key"
```

Start the interactive agent:

```bash
zynoxcode
```

Run a single prompt:

```bash
zynoxcode -p "Explain the project structure"
```

Choose a provider and model:

```bash
zynoxcode --provider deepseek --model deepseek-chat
```

## Providers

| Provider | ID | Environment variables | Default model |
| --- | --- | --- | --- |
| OpenAI | `openai` | `OPENAI_API_KEY` | `gpt-4o` |
| Anthropic | `anthropic` | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` |
| DeepSeek | `deepseek` | `DEEPSEEK_API_KEY` | `deepseek-chat` |
| Google Gemini | `google` | `GEMINI_API_KEY`, `GOOGLE_API_KEY` | `gemini-2.0-flash` |
| Grok (xAI) | `grok` | `XAI_API_KEY`, `GROK_API_KEY` | `grok-3` |

Keys can also be saved from the interactive session:

```text
/key openai sk-...
/provider anthropic
/model claude-sonnet-4-20250514
```

Saved keys are stored in `~/.zynoxcode/config.json` with file permissions `600`.

## Fullscreen Interface

When started in a TTY, ZynoxCode opens a fullscreen chat interface with a header bar, scrollable conversation viewport, message input box, and status bar.

Clickable controls:

- Provider pill: open the provider picker
- Model pill: open the model picker
- Auto pill: toggle shell command auto-approval
- Think pill: toggle model thinking and reasoning display
- Settings pill: open the settings page
- Help pill: open the help modal
- New chat pill: start a fresh conversation while keeping saved chats
- Chat title: click the conversation tag in the workspace row to open saved chats
- Brand label: open the about dialog
- Thinking entries: click to expand or collapse gray reasoning text
- Tool entries: click to expand or collapse tool output and file diff previews
- Modal rows and buttons: select providers/models/skills/settings and confirm or close dialogs
- Command confirmation buttons: No, Yes, Always Allow

Sliding and scrolling:

- Mouse wheel: scroll the conversation or modal content
- Drag the transcript: slide the conversation up and down
- Drag the scrollbar on the right: jump and slide through the conversation
- Click the scrollbar track: jump to that position

Keyboard controls:

| Key | Action |
| --- | --- |
| `Enter` | Send message or run command |
| `Tab` | Complete the selected slash command |
| `Up` / `Down` | Prompt history or menu navigation |
| `Left` / `Right` | Move the input cursor |
| `PageUp` / `PageDown` | Scroll the conversation |
| `Esc` | Cancel request, clear input, or close a modal |
| `Ctrl+C` | Cancel request, clear input, or exit |
| `Ctrl+A` / `Ctrl+E` | Move cursor to start or end |
| `Ctrl+U` / `Ctrl+K` | Delete before or after cursor |
| `Ctrl+W` | Delete previous word |

Typing `/` opens a clickable command palette. API keys saved with `/key` are not placed in prompt history.

Thinking and file previews:

- Responses and thinking stream live, and tool calls execute and render one file or step at a time with their diff previews.
- While a tool is running, the tool entry and status bar show a live label such as `Editing app.txt...`, `Writing new.txt...`, or `Running npm test...`.
- When a model returns reasoning, ZynoxCode shows a compact `✻ Thinking` block before the answer or tool step. Click the block to expand the full reasoning in gray italic text, and click again to collapse it.
- Each assistant turn between tool phases produces its own Thinking block when the model reasons again.
  - Streaming is implemented with SSE for OpenAI-compatible, Anthropic, and Google Gemini APIs, with automatic JSON fallback for compatible gateways and proxies.
  - Anthropic extended thinking is enabled for supported Claude 4 and Claude 3.7 models and preserves signed thinking blocks across tool calls.
- Google Gemini thinking is enabled for Gemini 2.5 and newer models, with thought summaries and thought signature preservation across tool calls.
- DeepSeek reasoner reasoning and OpenAI-compatible reasoning fields are displayed when the provider returns them.
- For models without native reasoning, enabling thinking asks the model to start its turn with `<think>...</think>` tags, which are extracted into a Thinking block and removed from the final content.
- File-changing tools show a `± path +additions -deletions` preview with unified diff lines. Click a tool entry to expand or collapse the full diff.
- Use `/think` or the header pill to toggle thinking on or off.

Shell command confirmation:

- When a shell command needs approval, the confirmation dialog offers `No`, `Yes`, and `Always Allow`.
- `Always Allow` (or pressing `a`, or answering `a` in non-TTY mode) approves shell commands for the current conversation only.
- Session Always Allow is not written to the configuration file. The header shows `auto:session` while it is active.
- Session Always Allow resets when a new conversation starts with `/new`, the `new chat` pill, `/clear`, or when a new session starts.
- Persisted auto-approval remains available through `/auto`, the `auto` header pill, the `--yolo` flag, or `autoApprove` in the config file.

When input is not a TTY, or when using `-p`, ZynoxCode falls back to a line-based terminal interface so piping and scripts continue to work.

## Skills

ZynoxCode discovers skills at startup and after workspace changes. A skill is a directory containing `SKILL.md` with optional YAML frontmatter:

```markdown
---
name: my-skill
description: When and how to use this skill
---

# My Skill

Step-by-step instructions for the agent.
```

Skill search locations:

- `<workspace>/.zynoxcode/skills`
- `<workspace>/.agents/skills`
- `~/.zynoxcode/skills`
- `~/.agents/skills`
- `~/.config/zynoxcode/skills`

Skills can also be single `.md` files placed directly in a skill directory.

Installed skills are listed in the agent system prompt. When a task matches a skill, the agent calls the `load_skill` tool to read the full `SKILL.md` and follows its instructions. Skill directories are readable by the file tools, including referenced assets and documentation.

Use `/skills` or the Skills row in `/settings` to browse skills, inspect their content, or reload them.

## Settings Page

Open the settings page with `/settings` or by clicking the `settings` pill in the header. The settings page contains clickable rows for:

- Provider and model pickers
- Thinking toggle
- Persisted command auto-approval
- Session Always Allow toggle
- Workspace information
- Conversations history and current chat management
- API keys
- Skills browser and reload
- Tools reference
- System information
- Configuration summary
- About dialog

Toggling a setting updates the configuration and returns to the settings page.

## Conversation Storage

Conversations are stored automatically as JSON files under `~/.zynoxcode/conversations/`.

- Each conversation stores its title, timestamps, provider, model, workspace, message history, and transcript blocks including thinking, tool output, and file diff previews.
- The first user message triggers an AI-generated short title for the conversation. If the title request fails, the first message is used as a fallback title.
- Use the `new chat` pill in the header, `/new`, or `/clear` to start a fresh conversation. The previous conversation remains saved.
- Click the chat title tag in the workspace row, use `/chats`, or open the Conversations row in `/settings` to browse and restore saved conversations.
- The chat history modal can also delete the current conversation from disk.
- Starting a new session opens a fresh chat; saved conversations remain available through `/chats`.

## Interactive Commands

| Command | Description |
| --- | --- |
| `/help` | Show usage and commands |
| `/provider` | List providers and key status |
| `/provider <name>` | Switch provider |
| `/model` | Show current and available models |
| `/model <name>` | Set model for the current provider |
| `/models` | List suggested models for the current provider |
| `/key` | Show API key status for all providers |
| `/key <provider>` | Show key details and where to get one |
| `/key <provider> <api_key>` | Save an API key for a provider |
| `/config` | Show active configuration |
| `/new` | Start a new conversation |
| `/clear` | Alias for starting a new conversation |
| `/chats` | Open saved conversation history |
| `/sys` | Show system and environment information |
| `/tools` | List agent tools |
| `/cwd` | Show the workspace directory |
| `/cwd <path>` | Change the workspace directory |
| `/auto` | Toggle shell command auto-approval |
| `/think` | Toggle model thinking and reasoning display |
| `/settings` | Open the settings page |
| `/skills` | Browse, inspect, and reload skills |
| `/logo` | Reprint the banner |
| `/version` | Show version and links |
| `/exit`, `/quit` | Exit |

## CLI Options

```text
zynoxcode [options] [prompt]

-p, --prompt <text>      Run a single prompt and exit
--provider <name>        Provider: openai, anthropic, deepseek, google, grok
-m, --model <name>       Model name for the selected provider
--cwd <path>             Workspace directory (defaults to current directory)
--yolo                   Auto-approve shell command execution
-v, --version            Print version
-h, --help               Print help
```

## Agent Tools

| Tool | Description |
| --- | --- |
| `read_file` | Read a file or a line range |
| `write_file` | Create or overwrite a file |
| `edit_file` | Replace exact text in a file |
| `delete_path` | Delete a file or directory |
| `move_path` | Move or rename a path |
| `create_directory` | Create directories |
| `list_files` | List files, optionally recursively |
| `find_files` | Find files by glob pattern |
| `search_files` | Search file contents with a regular expression |
| `load_skill` | Load the full instructions for an available skill |
| `run_command` | Execute a shell command in the workspace |
| `system_info` | Report OS, CPU, memory, shell, Node, and git details |

File operations are restricted to the workspace directory by default. Shell commands require confirmation unless auto-approval is enabled with `--yolo`, `/auto`, or the config file. A safety policy blocks destructive commands such as filesystem wipe, disk formatting, and system shutdown patterns.

## Configuration

Configuration file: `~/.zynoxcode/config.json`

```json
{
  "provider": "openai",
  "models": {
    "openai": "gpt-4o"
  },
  "apiKeys": {
    "openai": "your-key"
  },
  "baseUrls": {},
  "autoApprove": false,
  "allowOutsideWorkspace": false,
  "thinking": true
}
```

Environment variables take effect for providers that do not have a saved key. Custom API endpoints can be configured with `baseUrls` for OpenAI-compatible gateways or proxies.

## Development

```bash
npm install
npm run build
npm start
```

Project layout:

```text
src/cli.ts        CLI entry point and interactive commands
src/agent.ts      Agent loop, system prompt, context management
src/providers.ts  OpenAI-compatible, Anthropic, and Gemini API clients
src/tools.ts      Tool definitions and workspace execution
src/tui.ts        Fullscreen terminal UI with mouse, modals, scrolling, and command palette
src/ui.ts         Line-based terminal UI and readline wrapper for non-TTY mode
src/diff.ts       Unified diff generation for file change previews
src/skills.ts     Skill discovery, frontmatter parsing, and loading
src/conversations.ts  Conversation persistence and listing
src/logo.ts       ASCII logos
src/config.ts     Configuration and key resolution
src/system.ts     System information detection
src/types.ts      Shared types
src/constants.ts  App constants
```

## Links

- GitHub: https://github.com/BugeStudioTeam/ZynoxCode
- Issues: https://github.com/BugeStudioTeam/ZynoxCode/issues

## License

MIT License. Copyright (c) 2026 BugeStudioTeam.
