export type ProviderId = "openai" | "anthropic" | "deepseek" | "google" | "grok";

export type MessageRole = "system" | "user" | "assistant" | "tool";

export type ConfirmDecision = "yes" | "no" | "always";

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
  thoughtSignature?: string;
}

export interface Message {
  role: MessageRole;
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
  reasoning?: string;
  reasoningBlocks?: unknown[];
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface FilePreview {
  path: string;
  kind: "create" | "modify" | "delete";
  diff: string;
  additions: number;
  deletions: number;
}

export interface ToolResult {
  ok: boolean;
  content: string;
  summary?: string;
  preview?: FilePreview;
}

export interface ProviderReply {
  content: string;
  toolCalls: ToolCall[];
  reasoning?: string;
  reasoningBlocks?: unknown[];
}

export interface ProviderRuntime {
  id: ProviderId;
  label: string;
  model: string;
  apiKey: string;
  baseUrl: string;
  thinking: boolean;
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
  printThinking(text: string): void;
  printAssistant(text: string, label: string): void;
  printToolCall(name: string, summary: string, progress?: string): void;
  printToolResult(result: ToolResult): void;
  startSpinner(label: string): void;
  stopSpinner(): void;
  printWarning(message: string): void;
  line(text?: string): void;
  beginReasoning(): void;
  appendReasoning(text: string): void;
  endReasoning(text: string): void;
  beginResponse(label: string): void;
  appendResponse(text: string): void;
  endResponse(text: string, label: string): void;
}
