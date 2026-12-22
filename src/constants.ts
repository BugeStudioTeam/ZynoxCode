import os from "node:os";
import path from "node:path";

export const APP_NAME = "ZynoxCode";
export const DEVELOPER = "BugeStudioTeam";
export const GITHUB_URL = "https://github.com/BugeStudioTeam/ZynoxCode";
export const BRAND_COLOR = "#818CF8";
export const BRAND_COLOR_256 = "38;5;105";

export const CONFIG_DIR = path.join(os.homedir(), ".zynoxcode");
export const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");
export const CONVERSATIONS_DIR = path.join(CONFIG_DIR, "conversations");

export const MAX_TOOL_OUTPUT = 30000;
export const MAX_CONTEXT_MESSAGES = 80;
export const MAX_CONTEXT_CHARS = 240000;
export const MAX_AGENT_STEPS = 30;
export const REQUEST_TIMEOUT_MS = 180000;
