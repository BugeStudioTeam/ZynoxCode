export type ProviderId = "openai" | "anthropic" | "deepseek" | "google" | "grok";

export type MessageRole = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface Message {
  role: MessageRole;
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolResult {
  ok: boolean;
  content: string;
  summary?: string;
}

export interface ProviderReply {
  content: string;
  toolCalls: ToolCall[];
}

export interface ProviderRuntime {
  id: ProviderId;
  label: string;
  model: string;
  apiKey: string;
  baseUrl: string;
}

export interface ProviderMeta {
  id: ProviderId;
  label: string;
  defaultModel: string;
  models: string[];
  envKeys: string[];
  defaultBaseUrl: string;
  keyUrl: string;
}

export interface AgentUI {
  printUser(text: string): void;
  printAssistant(text: string, label: string): void;
  printToolCall(name: string, summary: string): void;
  printToolResult(result: ToolResult): void;
  startSpinner(label: string): void;
  stopSpinner(): void;
  printWarning(message: string): void;
  line(text?: string): void;
}
