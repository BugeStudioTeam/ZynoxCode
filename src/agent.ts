import { APP_NAME, DEVELOPER, GITHUB_URL, MAX_AGENT_STEPS, MAX_CONTEXT_CHARS, MAX_CONTEXT_MESSAGES, VERSION } from "./constants.js";
import { chat } from "./providers.js";
import { formatSystemInfo, gatherSystemInfo } from "./system.js";
import { executeTool, summarizeToolArguments, TOOL_DEFS } from "./tools.js";
import type { ToolContext } from "./tools.js";
import type { AgentUI, Message, ProviderRuntime } from "./types.js";

function messageSize(message: Message): number {
  let size = message.content.length + (message.reasoning?.length ?? 0);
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

function extractTaggedThinking(content: string): { content: string; reasoning?: string } {
  let remaining = content.trimStart();
  const parts: string[] = [];
  while (true) {
    const match = /^<(think|thinking)>/i.exec(remaining);
    if (!match) {
      break;
    }
    const closeTag = `</${match[1].toLowerCase()}>`;
    const closeIndex = remaining.toLowerCase().indexOf(closeTag, match[0].length);
    if (closeIndex < 0) {
      break;
    }
    parts.push(remaining.slice(match[0].length, closeIndex).trim());
    remaining = remaining.slice(closeIndex + closeTag.length).trimStart();
  }
  if (parts.length === 0) {
    return { content };
  }
  return {
    content: remaining,
    reasoning: parts.filter((part) => part.length > 0).join("\n\n") || undefined
  };
}

export class Agent {
  private history: Message[] = [];
  private systemInfoText: string;

  constructor(
    private runtime: ProviderRuntime,
    private workspace: string,
    private readonly ui: AgentUI,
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

  private hasNativeThinking(): boolean {
    if (!this.runtime.thinking) {
      return false;
    }
    const model = this.runtime.model.toLowerCase();
    if (this.runtime.id === "anthropic") {
      return (
        model.includes("claude-sonnet-4") ||
        model.includes("claude-opus-4") ||
        model.includes("claude-haiku-4") ||
        model.includes("claude-3-7") ||
        model.includes("claude-3.7")
      );
    }
    if (this.runtime.id === "google") {
      return model.includes("gemini-2.5") || model.includes("gemini-3") || model.includes("thinking");
    }
    if (this.runtime.id === "deepseek") {
      return model.includes("reasoner");
    }
    return false;
  }

  private buildSystemPrompt(): string {
    const rules = [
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
      "10. Think carefully before acting. For complex tasks, reason through the approach, inspect evidence, and verify the outcome."
    ];
    if (this.runtime.thinking && !this.hasNativeThinking()) {
      rules.push(
        "11. Thinking is enabled. Begin your response or tool-call turn with a short <think>...</think> block containing your step-by-step reasoning, then continue with the answer or tool call outside the tags. The interface extracts the tags into a collapsible Thinking block. Do not repeat the tags in the final content."
      );
    }
    rules.push(
      "",
      `Current provider: ${this.runtime.label}`,
      `Current model: ${this.runtime.model}`,
      `Thinking: ${this.runtime.thinking ? "enabled" : "disabled"}`,
      "",
      "Environment:",
      this.systemInfoText
    );
    return rules.join("\n");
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
      const tagged = extractTaggedThinking(reply.content);
      const reasoning =
        [reply.reasoning?.trim(), tagged.reasoning?.trim()].filter((part): part is string => Boolean(part)).join("\n\n") ||
        undefined;
      const content = tagged.content;
      if (reasoning) {
        this.ui.printThinking(reasoning);
      }
      if (reply.toolCalls.length === 0) {
        this.ui.stopSpinner();
        if (content.trim()) {
          this.ui.printAssistant(content, label);
        } else {
          this.ui.line();
          this.ui.printWarning("The model returned an empty response.");
        }
        this.history.push({
          role: "assistant",
          content,
          reasoning,
          reasoningBlocks: reply.reasoningBlocks
        });
        return;
      }
      if (content.trim()) {
        this.ui.printAssistant(content, label);
      }
      this.history.push({
        role: "assistant",
        content,
        toolCalls: reply.toolCalls,
        reasoning,
        reasoningBlocks: reply.reasoningBlocks
      });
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
