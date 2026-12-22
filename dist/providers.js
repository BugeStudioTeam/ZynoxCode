import { REQUEST_TIMEOUT_MS } from "./constants.js";
export const PROVIDERS = {
    openai: {
        id: "openai",
        label: "OpenAI",
        defaultModel: "gpt-4o",
        models: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini", "o4-mini", "o3"],
        envKeys: ["OPENAI_API_KEY"],
        defaultBaseUrl: "https://api.openai.com/v1",
        keyUrl: "https://platform.openai.com/api-keys"
    },
    anthropic: {
        id: "anthropic",
        label: "Anthropic",
        defaultModel: "claude-sonnet-4-20250514",
        models: [
            "claude-sonnet-4-20250514",
            "claude-opus-4-20250514",
            "claude-3-7-sonnet-latest",
            "claude-3-5-sonnet-latest",
            "claude-3-5-haiku-latest"
        ],
        envKeys: ["ANTHROPIC_API_KEY"],
        defaultBaseUrl: "https://api.anthropic.com/v1",
        keyUrl: "https://console.anthropic.com/settings/keys"
    },
    deepseek: {
        id: "deepseek",
        label: "DeepSeek",
        defaultModel: "deepseek-chat",
        models: ["deepseek-chat", "deepseek-reasoner"],
        envKeys: ["DEEPSEEK_API_KEY"],
        defaultBaseUrl: "https://api.deepseek.com/v1",
        keyUrl: "https://platform.deepseek.com/api_keys"
    },
    google: {
        id: "google",
        label: "Google Gemini",
        defaultModel: "gemini-2.0-flash",
        models: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"],
        envKeys: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
        defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
        keyUrl: "https://aistudio.google.com/app/apikey"
    },
    grok: {
        id: "grok",
        label: "Grok (xAI)",
        defaultModel: "grok-3",
        models: ["grok-3", "grok-3-mini", "grok-2-1212"],
        envKeys: ["XAI_API_KEY", "GROK_API_KEY"],
        defaultBaseUrl: "https://api.x.ai/v1",
        keyUrl: "https://console.x.ai"
    }
};
export const PROVIDER_ORDER = ["openai", "anthropic", "deepseek", "google", "grok"];
export function isProviderId(value) {
    return Object.prototype.hasOwnProperty.call(PROVIDERS, value);
}
function safeJsonParse(value) {
    if (!value || !value.trim()) {
        return {};
    }
    try {
        const parsed = JSON.parse(value);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed;
        }
        return {};
    }
    catch {
        return {};
    }
}
async function requestJson(url, init, signal) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, REQUEST_TIMEOUT_MS);
    const onAbort = () => {
        controller.abort();
    };
    if (signal) {
        if (signal.aborted) {
            controller.abort();
        }
        else {
            signal.addEventListener("abort", onAbort, { once: true });
        }
    }
    try {
        const response = await fetch(url, { ...init, signal: controller.signal });
        const text = await response.text();
        let data = null;
        if (text) {
            try {
                data = JSON.parse(text);
            }
            catch {
                data = null;
            }
        }
        if (!response.ok) {
            const record = data && typeof data === "object" ? data : null;
            const errorField = record?.error;
            let message = "";
            if (errorField && typeof errorField === "object") {
                const m = errorField.message;
                if (typeof m === "string") {
                    message = m;
                }
            }
            else if (typeof errorField === "string") {
                message = errorField;
            }
            if (!message && record && typeof record.message === "string") {
                message = record.message;
            }
            if (!message) {
                message = text || "Empty error response";
            }
            throw new Error(`HTTP ${response.status} ${response.statusText}: ${message.trim()}`);
        }
        if (data === null) {
            throw new Error("Provider returned a non-JSON response");
        }
        return data;
    }
    catch (error) {
        if (signal?.aborted) {
            throw new Error("Request cancelled");
        }
        if (timedOut) {
            throw new Error(`Request timed out after ${Math.round(REQUEST_TIMEOUT_MS / 1000)}s`);
        }
        throw error;
    }
    finally {
        clearTimeout(timer);
        if (signal) {
            signal.removeEventListener("abort", onAbort);
        }
    }
}
function extractOpenAIContent(content) {
    if (typeof content === "string") {
        return content;
    }
    if (Array.isArray(content)) {
        const parts = [];
        for (const part of content) {
            if (part && typeof part === "object") {
                const text = part.text;
                if (typeof text === "string") {
                    parts.push(text);
                }
            }
        }
        return parts.join("");
    }
    return "";
}
function errorMessageFromText(text) {
    if (!text) {
        return "";
    }
    try {
        const parsed = JSON.parse(text);
        const errorField = parsed.error;
        if (errorField && typeof errorField === "object") {
            const message = errorField.message;
            if (typeof message === "string") {
                return message;
            }
        }
        if (typeof errorField === "string") {
            return errorField;
        }
        if (typeof parsed.message === "string") {
            return parsed.message;
        }
    }
    catch {
        return text;
    }
    return text;
}
function eventErrorMessage(event) {
    const errorField = event.error;
    if (errorField && typeof errorField === "object") {
        const message = errorField.message;
        if (typeof message === "string") {
            return message;
        }
    }
    if (typeof errorField === "string") {
        return errorField;
    }
    if (typeof event.message === "string") {
        return event.message;
    }
    return "Provider stream error";
}
async function requestStreaming(url, init, signal, onEvent) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, REQUEST_TIMEOUT_MS);
    const onAbort = () => {
        controller.abort();
    };
    if (signal) {
        if (signal.aborted) {
            controller.abort();
        }
        else {
            signal.addEventListener("abort", onAbort, { once: true });
        }
    }
    try {
        const response = await fetch(url, { ...init, signal: controller.signal });
        if (!response.ok) {
            const text = await response.text();
            const message = errorMessageFromText(text) || "Empty error response";
            throw new Error(`HTTP ${response.status} ${response.statusText}: ${message.trim()}`);
        }
        const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
        if (contentType.includes("text/event-stream") && response.body) {
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            const handleLine = (line) => {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) {
                    return;
                }
                const payload = trimmed.slice(5).trim();
                if (!payload || payload === "[DONE]") {
                    return;
                }
                let parsed;
                try {
                    parsed = JSON.parse(payload);
                }
                catch {
                    return;
                }
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    const record = parsed;
                    if (record.error) {
                        throw new Error(eventErrorMessage(record));
                    }
                    onEvent(record);
                }
            };
            while (true) {
                const chunk = await reader.read();
                if (chunk.done) {
                    break;
                }
                buffer += decoder.decode(chunk.value, { stream: true });
                let newlineIndex = buffer.indexOf("\n");
                while (newlineIndex >= 0) {
                    const line = buffer.slice(0, newlineIndex).replace(/\r$/, "");
                    buffer = buffer.slice(newlineIndex + 1);
                    handleLine(line);
                    newlineIndex = buffer.indexOf("\n");
                }
            }
            buffer += decoder.decode();
            if (buffer.trim()) {
                handleLine(buffer);
            }
            return { sse: true };
        }
        const text = await response.text();
        let data = null;
        if (text) {
            try {
                data = JSON.parse(text);
            }
            catch {
                data = null;
            }
        }
        if (data === null) {
            throw new Error("Provider returned a non-JSON response");
        }
        return { sse: false, data };
    }
    catch (error) {
        if (signal?.aborted) {
            throw new Error("Request cancelled");
        }
        if (timedOut) {
            throw new Error(`Request timed out after ${Math.round(REQUEST_TIMEOUT_MS / 1000)}s`);
        }
        throw error;
    }
    finally {
        clearTimeout(timer);
        if (signal) {
            signal.removeEventListener("abort", onAbort);
        }
    }
}
function parseOpenAICompatibleResponse(data, callbacks) {
    const root = data;
    const choices = root.choices;
    if (!Array.isArray(choices) || choices.length === 0) {
        throw new Error("Provider returned no choices");
    }
    const choice = choices[0];
    const message = (choice.message ?? {});
    const content = extractOpenAIContent(message.content);
    const rawReasoning = message.reasoning_content ?? message.reasoning;
    const reasoning = typeof rawReasoning === "string" ? rawReasoning : extractOpenAIContent(rawReasoning);
    const toolCalls = [];
    const rawCalls = message.tool_calls;
    if (Array.isArray(rawCalls)) {
        rawCalls.forEach((raw, index) => {
            const call = raw;
            const fn = (call.function ?? {});
            const name = typeof fn.name === "string" ? fn.name : "";
            if (!name) {
                return;
            }
            const args = typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {});
            toolCalls.push({
                id: typeof call.id === "string" && call.id ? call.id : `call_${index}_${Date.now()}`,
                name,
                arguments: args
            });
        });
    }
    if (callbacks) {
        if (reasoning) {
            callbacks.onReasoningDelta?.(reasoning);
        }
        if (content) {
            callbacks.onTextDelta?.(content);
        }
    }
    return { content, toolCalls, reasoning: reasoning || undefined };
}
async function chatOpenAICompatible(runtime, messages, tools, signal, callbacks) {
    const payloadMessages = messages.map((message) => {
        if (message.role === "assistant") {
            if (message.toolCalls && message.toolCalls.length > 0) {
                return {
                    role: "assistant",
                    content: message.content || null,
                    tool_calls: message.toolCalls.map((call) => ({
                        id: call.id,
                        type: "function",
                        function: { name: call.name, arguments: call.arguments }
                    }))
                };
            }
            return { role: "assistant", content: message.content };
        }
        if (message.role === "tool") {
            return { role: "tool", tool_call_id: message.toolCallId ?? "", content: message.content };
        }
        return { role: message.role, content: message.content };
    });
    const body = {
        model: runtime.model,
        messages: payloadMessages
    };
    if (tools.length > 0) {
        body.tools = tools.map((tool) => ({
            type: "function",
            function: { name: tool.name, description: tool.description, parameters: tool.parameters }
        }));
        body.tool_choice = "auto";
    }
    const url = `${runtime.baseUrl}/chat/completions`;
    const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${runtime.apiKey}`
    };
    if (!callbacks) {
        const data = await requestJson(url, { method: "POST", headers, body: JSON.stringify(body) }, signal);
        return parseOpenAICompatibleResponse(data);
    }
    const streamBody = { ...body, stream: true };
    const toolAcc = new Map();
    let content = "";
    let reasoning = "";
    const result = await requestStreaming(url, { method: "POST", headers, body: JSON.stringify(streamBody) }, signal, (event) => {
        const choices = event.choices;
        if (!Array.isArray(choices) || choices.length === 0) {
            return;
        }
        const choice = choices[0];
        const delta = (choice.delta ?? {});
        const reasoningDelta = delta.reasoning_content ?? delta.reasoning;
        const reasoningText = typeof reasoningDelta === "string" ? reasoningDelta : extractOpenAIContent(reasoningDelta);
        if (reasoningText) {
            reasoning += reasoningText;
            callbacks.onReasoningDelta?.(reasoningText);
        }
        const textDelta = extractOpenAIContent(delta.content);
        if (textDelta) {
            content += textDelta;
            callbacks.onTextDelta?.(textDelta);
        }
        const rawCalls = delta.tool_calls;
        if (Array.isArray(rawCalls)) {
            rawCalls.forEach((raw, position) => {
                const call = raw;
                const index = typeof call.index === "number" ? call.index : position;
                let entry = toolAcc.get(index);
                if (!entry) {
                    entry = { id: "", name: "", arguments: "" };
                    toolAcc.set(index, entry);
                }
                if (typeof call.id === "string" && call.id) {
                    entry.id = call.id;
                }
                const fn = (call.function ?? {});
                if (typeof fn.name === "string") {
                    entry.name += fn.name;
                }
                if (typeof fn.arguments === "string") {
                    entry.arguments += fn.arguments;
                }
                else if (fn.arguments && typeof fn.arguments === "object") {
                    entry.arguments += JSON.stringify(fn.arguments);
                }
            });
        }
    });
    if (!result.sse) {
        return parseOpenAICompatibleResponse(result.data, callbacks);
    }
    const toolCalls = [];
    const entries = [...toolAcc.entries()].sort((a, b) => a[0] - b[0]);
    entries.forEach(([index, entry], position) => {
        if (!entry.name) {
            return;
        }
        toolCalls.push({
            id: entry.id || `call_${index}_${Date.now()}_${position}`,
            name: entry.name,
            arguments: entry.arguments || "{}"
        });
    });
    return { content, toolCalls, reasoning: reasoning || undefined };
}
function supportsAnthropicThinking(model) {
    const normalized = model.toLowerCase();
    return (normalized.includes("claude-sonnet-4") ||
        normalized.includes("claude-opus-4") ||
        normalized.includes("claude-haiku-4") ||
        normalized.includes("claude-3-7") ||
        normalized.includes("claude-3.7"));
}
function supportsGoogleThinking(model) {
    const normalized = model.toLowerCase();
    return (normalized.includes("gemini-2.5") ||
        normalized.includes("gemini-3") ||
        normalized.includes("thinking"));
}
function parseAnthropicResponse(data, callbacks) {
    const root = data;
    const blocks = root.content;
    if (!Array.isArray(blocks)) {
        throw new Error("Anthropic returned an unexpected response");
    }
    let content = "";
    const reasoningParts = [];
    const reasoningBlocks = [];
    const toolCalls = [];
    for (const raw of blocks) {
        const block = raw;
        if (block.type === "thinking") {
            if (typeof block.thinking === "string" && block.thinking.trim()) {
                reasoningParts.push(block.thinking);
            }
            reasoningBlocks.push(block);
        }
        else if (block.type === "redacted_thinking") {
            reasoningBlocks.push(block);
        }
        else if (block.type === "text" && typeof block.text === "string") {
            content += block.text;
        }
        else if (block.type === "tool_use") {
            const id = typeof block.id === "string" && block.id ? block.id : `toolu_${Date.now()}`;
            const name = typeof block.name === "string" ? block.name : "";
            if (name) {
                toolCalls.push({ id, name, arguments: JSON.stringify(block.input ?? {}) });
            }
        }
    }
    const reasoning = reasoningParts.join("\n\n") || undefined;
    if (callbacks) {
        if (reasoning) {
            callbacks.onReasoningDelta?.(reasoning);
        }
        if (content) {
            callbacks.onTextDelta?.(content);
        }
    }
    return {
        content,
        toolCalls,
        reasoning,
        reasoningBlocks: reasoningBlocks.length > 0 ? reasoningBlocks : undefined
    };
}
async function chatAnthropic(runtime, messages, tools, signal, callbacks) {
    const systemParts = [];
    const converted = [];
    const thinkingEnabled = runtime.thinking && supportsAnthropicThinking(runtime.model);
    let lastWasToolResult = false;
    for (const message of messages) {
        if (message.role === "system") {
            systemParts.push(message.content);
            continue;
        }
        if (message.role === "user") {
            converted.push({ role: "user", content: message.content });
            lastWasToolResult = false;
            continue;
        }
        if (message.role === "assistant") {
            const blocks = [];
            if (thinkingEnabled && message.reasoningBlocks && message.reasoningBlocks.length > 0) {
                for (const rawBlock of message.reasoningBlocks) {
                    if (rawBlock && typeof rawBlock === "object") {
                        blocks.push(rawBlock);
                    }
                }
            }
            if (message.content && message.content.trim()) {
                blocks.push({ type: "text", text: message.content });
            }
            if (message.toolCalls) {
                for (const call of message.toolCalls) {
                    blocks.push({
                        type: "tool_use",
                        id: call.id,
                        name: call.name,
                        input: safeJsonParse(call.arguments)
                    });
                }
            }
            if (blocks.length === 0) {
                blocks.push({ type: "text", text: "(no content)" });
            }
            converted.push({ role: "assistant", content: blocks });
            lastWasToolResult = false;
            continue;
        }
        if (message.role === "tool") {
            const block = {
                type: "tool_result",
                tool_use_id: message.toolCallId ?? "",
                content: message.content
            };
            if (lastWasToolResult) {
                const last = converted[converted.length - 1];
                last.content.push(block);
            }
            else {
                converted.push({ role: "user", content: [block] });
                lastWasToolResult = true;
            }
        }
    }
    const body = {
        model: runtime.model,
        max_tokens: 8192,
        messages: converted
    };
    if (systemParts.length > 0) {
        body.system = systemParts.join("\n\n");
    }
    if (tools.length > 0) {
        body.tools = tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.parameters
        }));
    }
    if (thinkingEnabled) {
        body.thinking = { type: "enabled", budget_tokens: 4096 };
    }
    const url = `${runtime.baseUrl}/messages`;
    const headers = {
        "Content-Type": "application/json",
        "x-api-key": runtime.apiKey,
        "anthropic-version": "2023-06-01"
    };
    if (!callbacks) {
        const data = await requestJson(url, { method: "POST", headers, body: JSON.stringify(body) }, signal);
        return parseAnthropicResponse(data);
    }
    const blockStates = new Map();
    const reasoningParts = [];
    const reasoningBlocks = [];
    const toolCalls = [];
    let content = "";
    const finalizeBlock = (index) => {
        const state = blockStates.get(index);
        if (!state) {
            return;
        }
        blockStates.delete(index);
        if (state.type === "thinking") {
            if (state.thinking.trim()) {
                reasoningParts.push(state.thinking);
            }
            reasoningBlocks.push({ type: "thinking", thinking: state.thinking, signature: state.signature });
        }
        else if (state.type === "redacted_thinking") {
            reasoningBlocks.push(state.raw);
        }
        else if (state.type === "text") {
            content += state.text;
        }
        else if (state.type === "tool_use") {
            if (state.name) {
                const args = state.inputJson || JSON.stringify(state.raw.input ?? {});
                toolCalls.push({ id: state.id || `toolu_${index}_${Date.now()}`, name: state.name, arguments: args });
            }
        }
    };
    const result = await requestStreaming(url, { method: "POST", headers, body: JSON.stringify({ ...body, stream: true }) }, signal, (event) => {
        const type = typeof event.type === "string" ? event.type : "";
        const index = typeof event.index === "number" ? event.index : 0;
        if (type === "content_block_start") {
            const cb = (event.content_block ?? {});
            const blockType = typeof cb.type === "string" ? cb.type : "";
            const state = {
                type: blockType,
                text: typeof cb.text === "string" ? cb.text : "",
                thinking: typeof cb.thinking === "string" ? cb.thinking : "",
                signature: typeof cb.signature === "string" ? cb.signature : "",
                id: typeof cb.id === "string" ? cb.id : "",
                name: typeof cb.name === "string" ? cb.name : "",
                inputJson: "",
                data: typeof cb.data === "string" ? cb.data : undefined,
                raw: cb
            };
            blockStates.set(index, state);
            if (state.text) {
                callbacks.onTextDelta?.(state.text);
            }
            if (state.thinking) {
                callbacks.onReasoningDelta?.(state.thinking);
            }
        }
        else if (type === "content_block_delta") {
            const state = blockStates.get(index);
            const delta = (event.delta ?? {});
            const deltaType = typeof delta.type === "string" ? delta.type : "";
            if (deltaType === "text_delta" && typeof delta.text === "string") {
                if (state) {
                    state.text += delta.text;
                }
                callbacks.onTextDelta?.(delta.text);
            }
            else if (deltaType === "thinking_delta" && typeof delta.thinking === "string") {
                if (state) {
                    state.thinking += delta.thinking;
                }
                callbacks.onReasoningDelta?.(delta.thinking);
            }
            else if (deltaType === "signature_delta" && typeof delta.signature === "string") {
                if (state) {
                    state.signature += delta.signature;
                }
            }
            else if (deltaType === "input_json_delta" && typeof delta.partial_json === "string") {
                if (state) {
                    state.inputJson += delta.partial_json;
                }
            }
        }
        else if (type === "content_block_stop") {
            finalizeBlock(index);
        }
    });
    if (!result.sse) {
        return parseAnthropicResponse(result.data, callbacks);
    }
    for (const index of [...blockStates.keys()]) {
        finalizeBlock(index);
    }
    return {
        content,
        toolCalls,
        reasoning: reasoningParts.join("\n\n") || undefined,
        reasoningBlocks: reasoningBlocks.length > 0 ? reasoningBlocks : undefined
    };
}
function sanitizeSchema(value) {
    if (Array.isArray(value)) {
        return value.map(sanitizeSchema);
    }
    if (value && typeof value === "object") {
        const input = value;
        const output = {};
        for (const [key, entry] of Object.entries(input)) {
            if (key === "additionalProperties" || key === "$schema" || key === "default") {
                continue;
            }
            output[key] = sanitizeSchema(entry);
        }
        return output;
    }
    return value;
}
function parseGoogleResponse(data, callbacks) {
    const root = data;
    const promptFeedback = root.promptFeedback;
    const candidates = root.candidates;
    if (!Array.isArray(candidates) || candidates.length === 0) {
        const blockReason = typeof promptFeedback?.blockReason === "string" ? promptFeedback.blockReason : "";
        throw new Error(blockReason ? `Google blocked the prompt: ${blockReason}` : "Google returned no candidates");
    }
    const candidate = candidates[0];
    const content = (candidate.content ?? {});
    const parts = Array.isArray(content.parts) ? content.parts : [];
    let text = "";
    let reasoning = "";
    const toolCalls = [];
    parts.forEach((raw, index) => {
        const part = raw;
        if (typeof part.text === "string") {
            if (part.thought === true) {
                reasoning += part.text;
            }
            else {
                text += part.text;
            }
        }
        const functionCall = part.functionCall;
        if (functionCall && typeof functionCall.name === "string") {
            toolCalls.push({
                id: `gemini_${index}_${Date.now()}`,
                name: functionCall.name,
                arguments: JSON.stringify(functionCall.args ?? {}),
                thoughtSignature: typeof part.thoughtSignature === "string" ? part.thoughtSignature : undefined
            });
        }
    });
    if (callbacks) {
        if (reasoning) {
            callbacks.onReasoningDelta?.(reasoning);
        }
        if (text) {
            callbacks.onTextDelta?.(text);
        }
    }
    return { content: text, toolCalls, reasoning: reasoning || undefined };
}
async function chatGoogle(runtime, messages, tools, signal, callbacks) {
    const systemParts = [];
    const contents = [];
    let lastWasToolResponse = false;
    for (const message of messages) {
        if (message.role === "system") {
            systemParts.push(message.content);
            continue;
        }
        if (message.role === "user") {
            contents.push({ role: "user", parts: [{ text: message.content }] });
            lastWasToolResponse = false;
            continue;
        }
        if (message.role === "assistant") {
            const parts = [];
            if (message.content && message.content.trim()) {
                parts.push({ text: message.content });
            }
            if (message.toolCalls) {
                for (const call of message.toolCalls) {
                    const part = {
                        functionCall: { name: call.name, args: safeJsonParse(call.arguments) }
                    };
                    if (call.thoughtSignature) {
                        part.thoughtSignature = call.thoughtSignature;
                    }
                    parts.push(part);
                }
            }
            if (parts.length === 0) {
                parts.push({ text: "(no content)" });
            }
            contents.push({ role: "model", parts });
            lastWasToolResponse = false;
            continue;
        }
        if (message.role === "tool") {
            const part = {
                functionResponse: {
                    name: message.toolName ?? "tool",
                    response: { result: message.content }
                }
            };
            if (lastWasToolResponse) {
                const last = contents[contents.length - 1];
                last.parts.push(part);
            }
            else {
                contents.push({ role: "user", parts: [part] });
                lastWasToolResponse = true;
            }
        }
    }
    const body = { contents };
    if (runtime.thinking && supportsGoogleThinking(runtime.model)) {
        body.generationConfig = { thinkingConfig: { includeThoughts: true } };
    }
    if (systemParts.length > 0) {
        body.systemInstruction = { parts: [{ text: systemParts.join("\n\n") }] };
    }
    if (tools.length > 0) {
        body.tools = [
            {
                functionDeclarations: tools.map((tool) => ({
                    name: tool.name,
                    description: tool.description,
                    parameters: sanitizeSchema(tool.parameters)
                }))
            }
        ];
        body.toolConfig = { functionCallingConfig: { mode: "AUTO" } };
    }
    const model = runtime.model.startsWith("models/") ? runtime.model : `models/${runtime.model}`;
    const headers = { "Content-Type": "application/json" };
    if (!callbacks) {
        const url = `${runtime.baseUrl}/${model}:generateContent?key=${encodeURIComponent(runtime.apiKey)}`;
        const data = await requestJson(url, { method: "POST", headers, body: JSON.stringify(body) }, signal);
        return parseGoogleResponse(data);
    }
    const url = `${runtime.baseUrl}/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(runtime.apiKey)}`;
    let content = "";
    let reasoning = "";
    let callIndex = 0;
    const toolCalls = [];
    const result = await requestStreaming(url, { method: "POST", headers, body: JSON.stringify(body) }, signal, (event) => {
        const candidates = event.candidates;
        if (!Array.isArray(candidates) || candidates.length === 0) {
            return;
        }
        const candidate = candidates[0];
        const candidateContent = (candidate.content ?? {});
        const parts = Array.isArray(candidateContent.parts) ? candidateContent.parts : [];
        for (const raw of parts) {
            const part = raw;
            if (typeof part.text === "string") {
                if (part.thought === true) {
                    reasoning += part.text;
                    callbacks.onReasoningDelta?.(part.text);
                }
                else {
                    content += part.text;
                    callbacks.onTextDelta?.(part.text);
                }
            }
            const functionCall = part.functionCall;
            if (functionCall && typeof functionCall.name === "string") {
                callIndex += 1;
                toolCalls.push({
                    id: `gemini_${callIndex}_${Date.now()}`,
                    name: functionCall.name,
                    arguments: JSON.stringify(functionCall.args ?? {}),
                    thoughtSignature: typeof part.thoughtSignature === "string" ? part.thoughtSignature : undefined
                });
            }
        }
    });
    if (!result.sse) {
        return parseGoogleResponse(result.data, callbacks);
    }
    return { content, toolCalls, reasoning: reasoning || undefined };
}
export async function chat(runtime, messages, tools, signal, callbacks) {
    if (!runtime.apiKey) {
        const meta = PROVIDERS[runtime.id];
        throw new Error(`Missing API key for ${meta.label}. Set ${meta.envKeys.join(" or ")} or run /key ${runtime.id} <api_key>.`);
    }
    switch (runtime.id) {
        case "anthropic":
            return chatAnthropic(runtime, messages, tools, signal, callbacks);
        case "google":
            return chatGoogle(runtime, messages, tools, signal, callbacks);
        case "openai":
        case "deepseek":
        case "grok":
            return chatOpenAICompatible(runtime, messages, tools, signal, callbacks);
    }
}
