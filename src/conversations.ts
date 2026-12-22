import fs from "node:fs";
import path from "node:path";
import { CONVERSATIONS_DIR } from "./constants.js";
import type { ProviderId } from "./types.js";

export interface StoredConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  provider: ProviderId | null;
  model: string;
  workspace: string;
  messages: unknown[];
  transcript: unknown[];
}

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  provider: ProviderId | null;
  model: string;
  workspace: string;
  messageCount: number;
}

function isSafeId(id: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(id);
}

function conversationPath(id: string): string {
  return path.join(CONVERSATIONS_DIR, `${id}.json`);
}

export function createConversationId(): string {
  return `conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function saveConversation(record: StoredConversation): boolean {
  if (!isSafeId(record.id)) {
    return false;
  }
  try {
    fs.mkdirSync(CONVERSATIONS_DIR, { recursive: true, mode: 0o700 });
    const target = conversationPath(record.id);
    const temp = `${target}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(temp, target);
    return true;
  } catch {
    return false;
  }
}

export function loadConversation(id: string): StoredConversation | null {
  if (!isSafeId(id)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(conversationPath(id), "utf8");
    const data = JSON.parse(raw) as Partial<StoredConversation>;
    if (!data || typeof data.id !== "string" || !isSafeId(data.id)) {
      return null;
    }
    return {
      id: data.id,
      title: typeof data.title === "string" ? data.title : "",
      createdAt: typeof data.createdAt === "string" ? data.createdAt : new Date().toISOString(),
      updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
      provider: typeof data.provider === "string" ? (data.provider as ProviderId) : null,
      model: typeof data.model === "string" ? data.model : "",
      workspace: typeof data.workspace === "string" ? data.workspace : "",
      messages: Array.isArray(data.messages) ? data.messages : [],
      transcript: Array.isArray(data.transcript) ? data.transcript : []
    };
  } catch {
    return null;
  }
}

export function listConversations(): ConversationSummary[] {
  try {
    if (!fs.existsSync(CONVERSATIONS_DIR)) {
      return [];
    }
    const files = fs.readdirSync(CONVERSATIONS_DIR).filter((file) => file.endsWith(".json"));
    const summaries: ConversationSummary[] = [];
    for (const file of files) {
      try {
        const raw = fs.readFileSync(path.join(CONVERSATIONS_DIR, file), "utf8");
        const data = JSON.parse(raw) as Partial<StoredConversation>;
        if (!data || typeof data.id !== "string" || !isSafeId(data.id)) {
          continue;
        }
        const messages = Array.isArray(data.messages) ? data.messages : [];
        const turns = messages.filter(
          (message) => message && typeof message === "object" && (message as Record<string, unknown>).role === "user"
        ).length;
        summaries.push({
          id: data.id,
          title: typeof data.title === "string" && data.title.trim() ? data.title : "New Chat",
          createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
          updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : "",
          provider: typeof data.provider === "string" ? (data.provider as ProviderId) : null,
          model: typeof data.model === "string" ? data.model : "",
          workspace: typeof data.workspace === "string" ? data.workspace : "",
          messageCount: turns
        });
      } catch {
        continue;
      }
    }
    summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return summaries;
  } catch {
    return [];
  }
}

export function deleteConversation(id: string): boolean {
  if (!isSafeId(id)) {
    return false;
  }
  try {
    fs.rmSync(conversationPath(id));
    return true;
  } catch {
    return false;
  }
}
