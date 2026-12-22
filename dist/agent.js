import { APP_NAME, DEVELOPER, GITHUB_URL, MAX_AGENT_STEPS, MAX_CONTEXT_CHARS, MAX_CONTEXT_MESSAGES } from "./constants.js";
import { getAppVersion } from "./version.js";
import { chat } from "./providers.js";
import { formatSystemInfo, gatherSystemInfo } from "./system.js";
import { describeToolProgress, executeTool, summarizeToolArguments, TOOL_DEFS } from "./tools.js";
function pause(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function messageSize(message) {
    let size = message.content.length + (message.reasoning?.length ?? 0);
    if (message.toolCalls) {
        for (const call of message.toolCalls) {
            size += call.name.length + call.arguments.length;
        }
    }
    return size;
}
function trimLeading(history) {
    while (history.length > 0 && history[0].role !== "user") {
        history.shift();
    }
    return history;
}
function extractTaggedThinking(content) {
    let remaining = content.trimStart();
    const parts = [];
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
    onThinking;
    onText;
    state = "detect";
    buffer = "";
    thinkingText = "";
    responseText = "";
    constructor(onThinking, onText) {
        this.onThinking = onThinking;
        this.onText = onText;
    }
    push(chunk) {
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
    drainThinking() {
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
    flush() {
        if (this.state === "thinking") {
            if (this.buffer) {
                this.thinkingText += this.buffer;
                this.onThinking(this.buffer);
                this.buffer = "";
            }
        }
        else if (this.state === "detect") {
            if (this.buffer) {
                this.responseText += this.buffer;
                this.onText(this.buffer);
                this.buffer = "";
            }
        }
    }
    get reasoning() {
        return this.thinkingText;
    }
    get content() {
        return this.responseText;
    }
}
export class Agent {
    runtime;
    workspace;
    ui;
    ctx;
    history = [];
    skills = [];
    systemInfoText;
    constructor(runtime, workspace, ui, ctx) {
        this.runtime = runtime;
        this.workspace = workspace;
        this.ui = ui;
        this.ctx = ctx;
        this.systemInfoText = formatSystemInfo(gatherSystemInfo(this.workspace));
    }
    updateRuntime(runtime) {
        this.runtime = runtime;
    }
    setWorkspace(workspace) {
        this.workspace = workspace;
        this.ctx.root = workspace;
        this.systemInfoText = formatSystemInfo(gatherSystemInfo(workspace));
    }
    setSkills(skills) {
        this.skills = skills;
    }
    clear() {
        this.history = [];
    }
    getHistory() {
        try {
            return JSON.parse(JSON.stringify(this.history));
        }
        catch {
            return [];
        }
    }
    setHistory(messages) {
        try {
            const cloned = JSON.parse(JSON.stringify(messages));
            this.history = Array.isArray(cloned) ? cloned : [];
        }
        catch {
            this.history = [];
        }
    }
    historyLength() {
        return this.history.length;
    }
    hasNativeThinking() {
        if (!this.runtime.thinking) {
            return false;
        }
        const model = this.runtime.model.toLowerCase();
        if (this.runtime.id === "anthropic") {
            return (model.includes("claude-sonnet-4") ||
                model.includes("claude-opus-4") ||
                model.includes("claude-haiku-4") ||
                model.includes("claude-3-7") ||
                model.includes("claude-3.7"));
        }
        if (this.runtime.id === "google") {
            return model.includes("gemini-2.5") || model.includes("gemini-3") || model.includes("thinking");
        }
        if (this.runtime.id === "deepseek") {
            return model.includes("reasoner");
        }
        return false;
    }
    buildSystemPrompt() {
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
        if (this.runtime.thinking && !this.hasNativeThinking()) {
            rules.push("11. Thinking is enabled. Begin your response or tool-call turn with a short <think>...</think> block containing your step-by-step reasoning, then continue with the answer or tool call outside the tags. The interface extracts the tags into a collapsible Thinking block. Do not repeat the tags in the final content.");
        }
        rules.push("");
        if (this.skills.length > 0) {
            rules.push("Available skills:");
            for (const skill of this.skills) {
                const description = skill.description.length > 280 ? `${skill.description.slice(0, 277)}...` : skill.description;
                rules.push(`- ${skill.name}: ${description} (file: ${skill.filePath})`);
            }
            rules.push("When a task matches a skill, call the load_skill tool with the skill name and follow its instructions. Skill base directories are readable with the file tools.");
        }
        else {
            rules.push("Available skills: none. Skills can be added under .zynoxcode/skills or .agents/skills in the workspace or home directory.");
        }
        rules.push("", `Current provider: ${this.runtime.label}`, `Current model: ${this.runtime.model}`, `Thinking: ${this.runtime.thinking ? "enabled" : "disabled"}`, "", "Environment:", this.systemInfoText);
        return rules.join("\n");
    }
    prepareMessages() {
        const system = { role: "system", content: this.buildSystemPrompt() };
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
    async send(userInput, signal) {
        this.ui.printUser(userInput);
        this.history.push({ role: "user", content: userInput });
        for (let step = 0; step < MAX_AGENT_STEPS; step += 1) {
            if (signal.aborted) {
                throw new Error("Request cancelled");
            }
            const messages = this.prepareMessages();
            const label = `${this.runtime.label} · ${this.runtime.model}`;
            this.ui.startSpinner(step === 0 ? `Thinking with ${this.runtime.label}...` : "Thinking...");
            let nativeReasoning = "";
            let reasoningStarted = false;
            let responseStarted = false;
            const ensureReasoning = () => {
                if (!reasoningStarted) {
                    reasoningStarted = true;
                    this.ui.beginReasoning();
                }
            };
            const ensureResponse = () => {
                if (!responseStarted) {
                    responseStarted = true;
                    this.ui.beginResponse(label);
                }
            };
            const parser = new ThinkTagStreamParser((text) => {
                if (text) {
                    ensureReasoning();
                    this.ui.appendReasoning(text);
                }
            }, (text) => {
                if (text) {
                    ensureResponse();
                    this.ui.appendResponse(text);
                }
            });
            let reply;
            try {
                reply = await chat(this.runtime, messages, TOOL_DEFS, signal, {
                    onReasoningDelta: (text) => {
                        if (!text) {
                            return;
                        }
                        nativeReasoning += text;
                        ensureReasoning();
                        this.ui.appendReasoning(text);
                    },
                    onTextDelta: (text) => {
                        if (text) {
                            parser.push(text);
                        }
                    }
                });
            }
            catch (error) {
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
            let reasoning = [nativeReasoning.trim(), parser.reasoning.trim()].filter((part) => part.length > 0).join("\n\n") || undefined;
            let content = parser.content;
            if (!reasoningStarted && !responseStarted && (reply.content || reply.reasoning)) {
                const tagged = extractTaggedThinking(reply.content);
                const parts = [reply.reasoning?.trim(), tagged.reasoning?.trim()].filter((part) => Boolean(part));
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
        this.ui.stopSpinner();
        this.ui.printWarning(`Reached the maximum of ${MAX_AGENT_STEPS} agent steps for one request.`);
    }
}
