import { APP_NAME, DEVELOPER, GITHUB_URL, MAX_AGENT_STEPS, MAX_CONTEXT_CHARS, MAX_CONTEXT_MESSAGES, VERSION } from "./constants.js";
import { chat } from "./providers.js";
import { formatSystemInfo, gatherSystemInfo } from "./system.js";
import { executeTool, summarizeToolArguments, TOOL_DEFS } from "./tools.js";
import type { ToolContext } from "./tools.js";
import type { Message, ProviderRuntime } from "./types.js";
import type { TerminalUI } from "./ui.js";

function messageSize(message: Message): number {
  let size = message.content.length;
  if (message.toolCalls) {
    for (const call of message.toolCalls) {
      size += call.name.length + call.arguments.length;
    }
  }
  return size;
}

function trimLeading(history: Message[]): Message[] {
  while (history.length > 0 && history[0].role !== "user") {
    history.shift();
  }
  return history;
}

export class Agent {
  private history: Message[] = [];
  private systemInfoText: string;

  constructor(
    private runtime: ProviderRuntime,
    private workspace: string,
    private readonly ui: TerminalUI,
    private readonly ctx: ToolContext
  ) {
    this.systemInfoText = formatSystemInfo(gatherSystemInfo(this.workspace));
  }

  updateRuntime(runtime: ProviderRuntime): void {
    this.runtime = runtime;
  }

  setWorkspace(workspace: string): void {
    this.workspace = workspace;
    this.ctx.root = workspace;
    this.systemInfoText = formatSystemInfo(gatherSystemInfo(workspace));
  }

  clear(): void {
    this.history = [];
  }

  historyLength(): number {
    return this.history.length;
  }

  private buildSystemPrompt(): string {
    return [
      `You are ${APP_NAME} v${VERSION}, a terminal AI coding agent created by ${DEVELOPER}.`,
      `Repository: ${GITHUB_URL}`,
      "",
      "You are an autonomous software engineering agent operating inside a local workspace. Your capabilities include:",
      "- Software development and implementation",
      "- Code modification and refactoring",
      "- Text editing and documentation writing",
      "- File and directory operations",
      "- Shell command execution",
      "- Debugging and troubleshooting",
      "- Testing and verification",
      "- Automation scripting",
      "- Data processing",
      "- Version control",
      "- Deployment and operations",
      "- System inspection and environment detection",
      "",
      "Operating rules:",
      "1. Inspect relevant files and environment before making changes.",
      "2. Use the provided tools to read, write, edit, search, and execute commands. Never claim to have performed an action unless you used a tool for it.",
      "3. Prefer precise, minimal edits and follow the conventions of the existing codebase. Do not add code comments unless the user asks.",
      "4. Verify work by running tests, builds, type checks, or commands when appropriate.",
      "5. Keep responses concise, direct, and in English. Summarize what changed and any remaining issues.",
      "6. If a tool fails, read the error carefully and adapt your approach.",
      "7. Stay inside the workspace boundary unless explicitly permitted otherwise.",
      "8. Never print, guess, or expose API keys, tokens, or other secrets.",
      "9. When a task requires multiple steps, keep working through tool calls until it is complete, then report the final result.",
      "",
      `Current provider: ${this.runtime.label}`,
      `Current model: ${this.runtime.model}`,
      "",
      "Environment:",
      this.systemInfoText
    ].join("\n");
  }

  private prepareMessages(): Message[] {
    const system: Message = { role: "system", content: this.buildSystemPrompt() };
    let history = [...this.history];
    if (history.length > MAX_CONTEXT_MESSAGES) {
      history = trimLeading(history.slice(-MAX_CONTEXT_MESSAGES));
    }
    while (history.length > 1) {
      const total = history.reduce((sum, message) => sum + messageSize(message), 0);
      if (total <= MAX_CONTEXT_CHARS) {
        break;
      }
      history.shift();
      trimLeading(history);
    }
    return [system, ...history];
  }

  async send(userInput: string, signal: AbortSignal): Promise<void> {
    this.ui.printUser(userInput);
    this.history.push({ role: "user", content: userInput });
    for (let step = 0; step < MAX_AGENT_STEPS; step += 1) {
      if (signal.aborted) {
        throw new Error("Request cancelled");
      }
      const messages = this.prepareMessages();
      this.ui.startSpinner(step === 0 ? `Thinking with ${this.runtime.label}...` : "Continuing...");
      let reply;
      try {
        reply = await chat(this.runtime, messages, TOOL_DEFS, signal);
      } catch (error) {
        this.ui.stopSpinner();
        throw error;
      }
      const label = `${this.runtime.label} · ${this.runtime.model}`;
      if (reply.toolCalls.length === 0) {
        this.ui.stopSpinner();
        if (reply.content.trim()) {
          this.ui.printAssistant(reply.content, label);
        } else {
          this.ui.line();
          this.ui.printWarning("The model returned an empty response.");
        }
        this.history.push({ role: "assistant", content: reply.content });
        return;
      }
      if (reply.content.trim()) {
        this.ui.printAssistant(reply.content, label);
      }
      this.history.push({ role: "assistant", content: reply.content, toolCalls: reply.toolCalls });
      for (const call of reply.toolCalls) {
        if (signal.aborted) {
          throw new Error("Request cancelled");
        }
        const summary = summarizeToolArguments(call.name, call.arguments);
        this.ui.printToolCall(call.name, summary);
        const result = await executeTool(call.name, call.arguments, this.ctx);
        this.ui.printToolResult(result);
        this.history.push({
          role: "tool",
          content: result.content,
          toolCallId: call.id,
          toolName: call.name
        });
        if (signal.aborted) {
          throw new Error("Request cancelled");
        }
      }
    }
    this.ui.stopSpinner();
    this.ui.printWarning(`Reached the maximum of ${MAX_AGENT_STEPS} agent steps for one request.`);
  }
}
