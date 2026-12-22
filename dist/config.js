import fsp from "node:fs/promises";
import fs from "node:fs";
import { CONFIG_DIR, CONFIG_FILE } from "./constants.js";
import { isProviderId, PROVIDERS } from "./providers.js";
const DEFAULT_CONFIG = {
    provider: null,
    models: {},
    apiKeys: {},
    baseUrls: {},
    autoApprove: false,
    allowOutsideWorkspace: false,
    thinking: true
};
function sanitizeProvider(value) {
    return typeof value === "string" && isProviderId(value) ? value : null;
}
function sanitizeMap(value, validate) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return {};
    }
    const result = {};
    for (const [key, entry] of Object.entries(value)) {
        if (isProviderId(key) && validate(entry)) {
            result[key] = entry;
        }
    }
    return result;
}
function isString(value) {
    return typeof value === "string";
}
export async function loadConfig() {
    try {
        const raw = await fsp.readFile(CONFIG_FILE, "utf8");
        const parsed = JSON.parse(raw);
        const config = {
            provider: sanitizeProvider(parsed.provider),
            models: sanitizeMap(parsed.models, isString),
            apiKeys: sanitizeMap(parsed.apiKeys, isString),
            baseUrls: sanitizeMap(parsed.baseUrls, isString),
            autoApprove: parsed.autoApprove === true,
            allowOutsideWorkspace: parsed.allowOutsideWorkspace === true,
            thinking: parsed.thinking !== false
        };
        return { config, exists: true };
    }
    catch {
        return { config: { ...DEFAULT_CONFIG, models: {}, apiKeys: {}, baseUrls: {} }, exists: false };
    }
}
export async function saveConfig(config) {
    if (!fs.existsSync(CONFIG_DIR)) {
        await fsp.mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
    }
    await fsp.writeFile(CONFIG_FILE, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    try {
        await fsp.chmod(CONFIG_FILE, 0o600);
    }
    catch {
        return;
    }
}
export function envApiKey(provider) {
    const meta = PROVIDERS[provider];
    for (const key of meta.envKeys) {
        const value = process.env[key];
        if (value && value.trim()) {
            return value.trim();
        }
    }
    return "";
}
export function resolveApiKey(config, provider) {
    const stored = config.apiKeys[provider];
    if (stored && stored.trim()) {
        return stored.trim();
    }
    return envApiKey(provider);
}
export function resolveBaseUrl(config, provider) {
    const custom = config.baseUrls[provider];
    if (custom && custom.trim()) {
        return custom.trim().replace(/\/+$/, "");
    }
    return PROVIDERS[provider].defaultBaseUrl;
}
export function resolveModel(config, provider, override) {
    if (override && override.trim()) {
        return override.trim();
    }
    const saved = config.models[provider];
    if (saved && saved.trim()) {
        return saved.trim();
    }
    return PROVIDERS[provider].defaultModel;
}
export function getRuntime(config, provider, modelOverride) {
    const meta = PROVIDERS[provider];
    return {
        id: provider,
        label: meta.label,
        model: resolveModel(config, provider, modelOverride),
        apiKey: resolveApiKey(config, provider),
        baseUrl: resolveBaseUrl(config, provider),
        thinking: config.thinking !== false
    };
}
export function detectProvider(config) {
    if (config.provider) {
        return config.provider;
    }
    const order = ["openai", "anthropic", "deepseek", "google", "grok"];
    for (const id of order) {
        if (resolveApiKey(config, id)) {
            return id;
        }
    }
    return "openai";
}
export function maskKey(key) {
    if (!key) {
        return "not set";
    }
    if (key.length <= 8) {
        return "********";
    }
    return `${key.slice(0, 4)}...${key.slice(-4)}`;
}
