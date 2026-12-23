import { APP_NAME, DEVELOPER, GITHUB_URL, MAX_CONTEXT_CHARS, MAX_CONTEXT_MESSAGES } from "./constants.js";
import { getAppVersion } from "./version.js";
import { chat } from "./providers.js";
import type { Skill } from "./skills.js";
import { formatSystemInfo, gatherSystemInfo } from "./system.js";
import { describeToolProgress, executeTool, summarizeToolArguments, TOOL_DEFS } from "./tools.js";
import type { ToolContext } from "./tools.js";
import type { AgentUI, Message, ProviderRuntime } from "./types.js";

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function messageSize(message: Message): number {
  let size = message.content.length + (message.reasoning?.length ?? 0);
  if (message.toolCalls) {
    for (const call of message.toolCalls) {
      size += call.name.length + call.arguments.length;
    }
  }
  return size;
}

function messageTotal(history: Message[]): number {
  return history.reduce((sum, message) => sum + messageSize(message), 0);
}

function nextTurnStart(history: Message[]): number {
  for (let index = 1; index < history.length; index += 1) {
    if (history[index].role === "user") {
      return index;
    }
  }
  return -1;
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

class ThinkTagStreamParser {
  private state: "detect" | "thinking" | "text" = "detect";
  private buffer = "";
  private thinkingText = "";
  private responseText = "";

  constructor(
    private readonly onThinking: (text: string) => void,
    private readonly onText: (text: string) => void
  ) {}

  push(chunk: string): void {
    if (!chunk) {
      return;
    }
    if (this.state === "text") {
      this.responseText += chunk;
      this.onText(chunk);
      return;
    }
    if (this.state === "thinking") {
      this.buffer += chunk;
      this.drainThinking();
      return;
    }
    this.buffer += chunk;
    const trimmedStart = this.buffer.trimStart();
    const lower = trimmedStart.toLowerCase();
    const openTag = lower.startsWith("<thinking>") ? "<thinking>" : lower.startsWith("<think>") ? "<think>" : null;
    if (openTag) {
      const after = trimmedStart.slice(openTag.length);
      this.buffer = "";
      this.state = "thinking";
      if (after) {
        this.buffer = after;
        this.drainThinking();
      }
      return;
    }
    const couldMatch = "<think>".startsWith(lower) || "<thinking>".startsWith(lower);
    if (couldMatch && lower.length < "<thinking>".length) {
      return;
    }
    this.state = "text";
    const text = this.buffer;
    this.buffer = "";
    if (text) {
      this.responseText += text;
      this.onText(text);
    }
  }

  private drainThinking(): void {
    const lower = this.buffer.toLowerCase();
    const closeThink = lower.indexOf("</think>");
    const closeThinking = lower.indexOf("</thinking>");
    let closeIndex = -1;
    let tagLength = 0;
    if (closeThink >= 0) {
      closeIndex = closeThink;
      tagLength = 8;
    }
    if (closeThinking >= 0 && (closeIndex < 0 || closeThinking < closeIndex)) {
      closeIndex = closeThinking;
      tagLength = 11;
    }
    if (closeIndex >= 0) {
      const before = this.buffer.slice(0, closeIndex);
      if (before) {
        this.thinkingText += before;
        this.onThinking(before);
      }
      const rest = this.buffer.slice(closeIndex + tagLength);
      this.buffer = "";
      this.state = "text";
      if (rest) {
        this.responseText += rest;
        this.onText(rest);
      }
      return;
    }
    const keep = 11;
    if (this.buffer.length > keep) {
      const emit = this.buffer.slice(0, this.buffer.length - keep);
      this.buffer = this.buffer.slice(this.buffer.length - keep);
      if (emit) {
        this.thinkingText += emit;
        this.onThinking(emit);
      }
    }
  }

  flush(): void {
    if (this.state === "thinking") {
      if (this.buffer) {
        this.thinkingText += this.buffer;
        this.onThinking(this.buffer);
        this.buffer = "";
      }
    } else if (this.state === "detect") {
      if (this.buffer) {
        this.responseText += this.buffer;
        this.onText(this.buffer);
        this.buffer = "";
      }
    }
  }

  get reasoning(): string {
    return this.thinkingText;
  }

  get content(): string {
    return this.responseText;
  }
}

export class Agent {
  private history: Message[] = [];
  private skills: Skill[] = [];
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

  setSkills(skills: Skill[]): void {
    this.skills = skills;
  }

  clear(): void {
    this.history = [];
  }

  getHistory(): Message[] {
    try {
      return JSON.parse(JSON.stringify(this.history)) as Message[];
    } catch {
      return [];
    }
  }

  setHistory(messages: Message[]): void {
    try {
      const cloned = JSON.parse(JSON.stringify(messages)) as Message[];
      this.history = Array.isArray(cloned) ? cloned : [];
    } catch {
      this.history = [];
    }
  }

  historyLength(): number {
    return this.history.length;
  }

  private buildSystemPrompt(): string {
    const rules = [
      `You are ${APP_NAME} v${getAppVersion()}, a terminal AI coding agent created by ${DEVELOPER}.`,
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
    if (this.runtime.thinking) {
      rules.push(
        "11. Thinking runs as a separate stage before every response and tool step. Use the provided stage reasoning as your plan, and write only the final answer or tool calls in your response. Do not include <think> tags in your response."
      );
    }
    rules.push("");
    if (this.skills.length > 0) {
      rules.push("Available skills:");
      for (const skill of this.skills) {
        const description =
          skill.description.length > 280 ? `${skill.description.slice(0, 277)}...` : skill.description;
        rules.push(`- ${skill.name}: ${description} (file: ${skill.filePath})`);
      }
      rules.push(
        "When a task matches a skill, call the load_skill tool with the skill name and follow its instructions. Skill base directories are readable with the file tools."
      );
    } else {
      rules.push(
        "Available skills: none. Skills can be added under .zynoxcode/skills or .agents/skills in the workspace or home directory."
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

  private compactHistory(history: Message[]): Message[] {
    const messages: Message[] = history.map((message) => ({
      ...message,
      toolCalls: message.toolCalls ? message.toolCalls.map((call) => ({ ...call })) : undefined,
      reasoningBlocks: message.reasoningBlocks ? [...message.reasoningBlocks] : undefined
    }));
    for (const message of messages) {
      message.reasoning = undefined;
    }
    let total = messageTotal(messages);
    if (total <= MAX_CONTEXT_CHARS) {
      return messages;
    }
    const capContent = (predicate: (message: Message) => boolean, cap: number): void => {
      for (const message of messages) {
        if (total <= MAX_CONTEXT_CHARS) {
          return;
        }
        if (!predicate(message) || message.content.length <= cap) {
          continue;
        }
        const removed = message.content.length - cap;
        message.content = `${message.content.slice(0, cap)}\n...[truncated ${removed} characters for context]`;
        total = messageTotal(messages);
      }
    };
    for (const cap of [12000, 4000, 1500]) {
      capContent((message) => message.role === "tool", cap);
      if (total <= MAX_CONTEXT_CHARS) {
        return messages;
      }
    }
    for (const cap of [8000, 2000]) {
      capContent((message) => message.role === "assistant", cap);
      if (total <= MAX_CONTEXT_CHARS) {
        return messages;
      }
    }
    const lastAssistantToolIndex = (() => {
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (messages[index].role === "assistant" && (messages[index].toolCalls?.length ?? 0) > 0) {
          return index;
        }
      }
      return -1;
    })();
    for (let index = 0; index < messages.length && total > MAX_CONTEXT_CHARS; index += 1) {
      const message = messages[index];
      if (message.role === "assistant" && message.reasoningBlocks && index !== lastAssistantToolIndex) {
        message.reasoningBlocks = undefined;
        total = messageTotal(messages);
      }
    }
    if (total <= MAX_CONTEXT_CHARS) {
      return messages;
    }
    for (const cap of [16000, 6000, 2000]) {
      capContent((message) => message.role === "user", cap);
      if (total <= MAX_CONTEXT_CHARS) {
        return messages;
      }
    }
    while (total > MAX_CONTEXT_CHARS) {
      let largestIndex = -1;
      let largestSize = 0;
      messages.forEach((message, index) => {
        if (message.content.length > largestSize) {
          largestSize = message.content.length;
          largestIndex = index;
        }
      });
      if (largestIndex < 0 || largestSize <= 200) {
        break;
      }
      const excess = total - MAX_CONTEXT_CHARS;
      const target = Math.max(200, largestSize - Math.max(excess, Math.floor(largestSize / 2)));
      const message = messages[largestIndex];
      const removed = message.content.length - target;
      message.content = `${message.content.slice(0, target)}\n...[truncated ${removed} characters for context]`;
      total = messageTotal(messages);
    }
    return messages;
  }

  private prepareMessages(): Message[] {
    const system: Message = { role: "system", content: this.buildSystemPrompt() };
    let history = this.history.slice();
    while (history.length > 0 && history[0].role !== "user") {
      history.shift();
    }
    while (history.length > MAX_CONTEXT_MESSAGES) {
      const next = nextTurnStart(history);
      if (next < 0) {
        break;
      }
      history = history.slice(next);
    }
    while (history.length > 0 && messageTotal(history) > MAX_CONTEXT_CHARS) {
      const next = nextTurnStart(history);
      if (next < 0) {
        break;
      }
      history = history.slice(next);
    }
    if (messageTotal(history) > MAX_CONTEXT_CHARS) {
      history = this.compactHistory(history);
    }
    return [system, ...history];
  }

  private buildThinkingContext(messages: Message[]): string {
    const entries: string[] = [];
    for (const message of messages) {
      if (message.role === "system") {
        continue;
      }
      if (message.role === "user") {
        entries.push(`User:\n${message.content}`);
      } else if (message.role === "assistant") {
        const parts: string[] = [];
        if (message.content.trim()) {
          parts.push(message.content);
        }
        if (message.toolCalls && message.toolCalls.length > 0) {
          for (const call of message.toolCalls) {
            const args = call.arguments.length > 600 ? `${call.arguments.slice(0, 600)}...` : call.arguments;
            parts.push(`[tool call ${call.name} ${args}]`);
          }
        }
        if (parts.length > 0) {
          entries.push(`Assistant:\n${parts.join("\n")}`);
        }
      } else if (message.role === "tool") {
        const content =
          message.content.length > 5000 ? `${message.content.slice(0, 5000)}\n...[truncated]` : message.content;
        entries.push(`Tool result (${message.toolName ?? "tool"}):\n${content}`);
      }
    }
    let context = entries.join("\n\n");
    const maxChars = 60000;
    if (context.length > maxChars) {
      context = `...[earlier context omitted]\n${context.slice(-maxChars)}`;
    }
    return context;
  }

  private async runThinkingPhase(messages: Message[], signal: AbortSignal): Promise<string> {
    const context = this.buildThinkingContext(messages);
    const phaseRuntime: ProviderRuntime = { ...this.runtime, thinking: false };
    const phaseMessages: Message[] = [
      {
        role: "system",
        content: [
          "You are the internal thinking stage of ZynoxCode, a terminal coding agent.",
          "Think before the next action and produce concise, concrete step-by-step reasoning for this stage only.",
          "Analyze the user request, prior reasoning, tool results, constraints, and likely next steps.",
          "Decide what should be inspected, changed, executed, or answered next.",
          "Do not call tools. Do not produce the final answer, final code, or a user-facing summary.",
          "Output only the private reasoning text for the Thinking block."
        ].join(" ")
      },
      {
        role: "user",
        content: `Current conversation and tool state:\n\n${context}\n\nWrite your reasoning for the next stage now.`
      }
    ];
    let phaseText = "";
    let started = false;
    const append = (text: string): void => {
      if (!text) {
        return;
      }
      if (!started) {
        started = true;
        this.ui.beginReasoning();
      }
      phaseText += text;
      this.ui.appendReasoning(text);
    };
    const parser = new ThinkTagStreamParser(append, append);
    let reply;
    try {
      reply = await chat(phaseRuntime, phaseMessages, [], signal, {
        onReasoningDelta: (text) => {
          if (text) {
            append(text);
          }
        },
        onTextDelta: (text) => {
          if (text) {
            parser.push(text);
          }
        }
      });
    } catch (error) {
      parser.flush();
      if (started) {
        this.ui.endReasoning(phaseText.trim());
      }
      if (signal.aborted) {
        throw error;
      }
      return "";
    }
    parser.flush();
    const cleaned = extractTaggedThinking(reply.content);
    if (!started && (reply.content || reply.reasoning)) {
      const text = [reply.reasoning?.trim(), cleaned.reasoning?.trim(), cleaned.content.trim()]
        .filter((part): part is string => Boolean(part))
        .join("\n\n");
      if (text) {
        started = true;
        this.ui.beginReasoning();
        this.ui.appendReasoning(text);
        phaseText = text;
      }
    }
    if (started) {
      this.ui.endReasoning(phaseText.trim());
    }
    return phaseText.trim() || reply.reasoning?.trim() || cleaned.content.trim() || "";
  }

  async send(userInput: string, signal: AbortSignal): Promise<void> {
    this.ui.printUser(userInput);
    this.history.push({ role: "user", content: userInput });
    for (let step = 0; ; step += 1) {
      if (signal.aborted) {
        throw new Error("Request cancelled");
      }
      const messages = this.prepareMessages();
      const label = `${this.runtime.label} · ${this.runtime.model}`;
      const thinkingEnabled = this.runtime.thinking;
      const requestRuntime: ProviderRuntime = thinkingEnabled ? { ...this.runtime, thinking: false } : this.runtime;
      let phaseReasoning = "";
      if (thinkingEnabled) {
        this.ui.startSpinner(step === 0 ? `Thinking with ${this.runtime.label}...` : "Thinking...");
        phaseReasoning = await this.runThinkingPhase(messages, signal);
        if (signal.aborted) {
          this.ui.stopSpinner();
          throw new Error("Request cancelled");
        }
        this.ui.stopSpinner();
      }
      let requestMessages = messages;
      if (phaseReasoning) {
        const [systemMessage, ...rest] = messages;
        requestMessages = [
          {
            ...systemMessage,
            content: `${systemMessage.content}\n\nCurrent stage reasoning (private plan for this step):\n${phaseReasoning}`
          },
          ...rest
        ];
      }
      this.ui.startSpinner(
        thinkingEnabled
          ? `Responding with ${this.runtime.label}...`
          : step === 0
            ? `Thinking with ${this.runtime.label}...`
            : "Continuing..."
      );
      let nativeReasoning = "";
      let reasoningStarted = false;
      let responseStarted = false;
      const ensureReasoning = (): void => {
        if (!reasoningStarted) {
          reasoningStarted = true;
          this.ui.beginReasoning();
        }
      };
      const ensureResponse = (): void => {
        if (!responseStarted) {
          responseStarted = true;
          this.ui.beginResponse(label);
        }
      };
      const parser = new ThinkTagStreamParser(
        (text) => {
          if (text) {
            ensureReasoning();
            this.ui.appendReasoning(text);
          }
        },
        (text) => {
          if (text) {
            ensureResponse();
            this.ui.appendResponse(text);
          }
        }
      );
      let reply;
      try {
        const callbacks: {
          onReasoningDelta?: (text: string) => void;
          onTextDelta: (text: string) => void;
        } = {
          onTextDelta: (text) => {
            if (text) {
              parser.push(text);
            }
          }
        };
        if (!thinkingEnabled) {
          callbacks.onReasoningDelta = (text) => {
            if (!text) {
              return;
            }
            nativeReasoning += text;
            ensureReasoning();
            this.ui.appendReasoning(text);
          };
        }
        reply = await chat(requestRuntime, requestMessages, TOOL_DEFS, signal, callbacks);
      } catch (error) {
        parser.flush();
        if (reasoningStarted) {
          const partial = [nativeReasoning.trim(), parser.reasoning.trim()].filter(Boolean).join("\n\n");
          this.ui.endReasoning(partial);
        }
        if (responseStarted) {
          this.ui.endResponse(parser.content, label);
        }
        this.ui.stopSpinner();
        throw error;
      }
      parser.flush();
      let reasoning =
        [nativeReasoning.trim(), parser.reasoning.trim()].filter((part) => part.length > 0).join("\n\n") || undefined;
      let content = parser.content;
      const fallbackReasoning = thinkingEnabled ? undefined : reply.reasoning;
      if (!reasoningStarted && !responseStarted && (reply.content || fallbackReasoning)) {
        const tagged = extractTaggedThinking(reply.content);
        const parts = [fallbackReasoning?.trim(), tagged.reasoning?.trim()].filter(
          (part): part is string => Boolean(part)
        );
        reasoning = parts.join("\n\n") || undefined;
        content = tagged.content;
      }
      if (!reasoningStarted && reasoning) {
        ensureReasoning();
        this.ui.appendReasoning(reasoning);
      }
      if (!responseStarted && content.trim()) {
        ensureResponse();
        this.ui.appendResponse(content);
      }
      if (reasoningStarted) {
        this.ui.endReasoning(reasoning ?? "");
      }
      if (responseStarted) {
        this.ui.endResponse(content, label);
      }
      this.ui.stopSpinner();
      if (reply.toolCalls.length === 0) {
        if (!content.trim()) {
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
        const progress = describeToolProgress(call.name, call.arguments);
        this.ui.stopSpinner();
        this.ui.printToolCall(call.name, summary, progress);
        this.ui.startSpinner(progress);
        await pause(30);
        if (signal.aborted) {
          this.ui.stopSpinner();
          throw new Error("Request cancelled");
        }
        const result = await executeTool(call.name, call.arguments, this.ctx);
        this.ui.stopSpinner();
        this.ui.printToolResult(result);
        this.history.push({
          role: "tool",
          content: result.content,
          toolCallId: call.id,
          toolName: call.name
        });
        await pause(30);
        if (signal.aborted) {
          throw new Error("Request cancelled");
        }
      }
    }
  }
}
