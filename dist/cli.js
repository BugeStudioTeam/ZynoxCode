#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Agent } from "./agent.js";
import { detectProvider, envApiKey, getRuntime, loadConfig, maskKey, resolveApiKey, saveConfig } from "./config.js";
import { APP_NAME, CONFIG_FILE, DEVELOPER, GITHUB_URL } from "./constants.js";
import { isProviderId, PROVIDER_ORDER, PROVIDERS } from "./providers.js";
import { discoverSkills, formatSkillDirectories } from "./skills.js";
import { formatSystemInfo, gatherSystemInfo } from "./system.js";
import { TOOL_DEFS } from "./tools.js";
import { Tui } from "./tui.js";
import { TerminalUI } from "./ui.js";
import { getAppVersion } from "./version.js";
process.stdout.on("error", (error) => {
    if (error.code === "EPIPE") {
        process.exit(0);
    }
    throw error;
});
function buildHelpText() {
    return [
        `${APP_NAME} v${getAppVersion()} - Terminal AI coding agent by ${DEVELOPER}`,
        GITHUB_URL,
        "",
        "Usage",
        `  ${APP_NAME.toLowerCase()} [options] [prompt]`,
        "",
        "Options",
        "  -p, --prompt <text>      Run a single prompt and exit",
        "  --provider <name>        Provider: openai, anthropic, deepseek, google, grok",
        "  -m, --model <name>       Model name for the selected provider",
        "  --cwd <path>             Workspace directory (defaults to current directory)",
        "  --yolo                   Auto-approve shell command execution",
        "  -v, --version            Print version",
        "  -h, --help               Print this help",
        "",
        "Environment",
        "  OPENAI_API_KEY           OpenAI",
        "  ANTHROPIC_API_KEY        Anthropic",
        "  DEEPSEEK_API_KEY         DeepSeek",
        "  GEMINI_API_KEY           Google Gemini (or GOOGLE_API_KEY)",
        "  XAI_API_KEY              Grok / xAI (or GROK_API_KEY)",
        "",
        "Interactive commands",
        "  /help  /provider  /model  /models  /key  /config  /settings  /clear  /sys  /tools  /skills  /cwd  /auto  /think  /logo  /version  /exit"
    ].join("\n");
}
function parseArgs(argv) {
    const options = {
        cwd: process.cwd(),
        showHelp: false,
        showVersion: false
    };
    const positional = [];
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        const next = () => {
            const value = argv[index + 1];
            if (value === undefined) {
                throw new Error(`Option ${arg} requires a value`);
            }
            index += 1;
            return value;
        };
        switch (arg) {
            case "-h":
            case "--help":
                options.showHelp = true;
                break;
            case "-v":
            case "--version":
                options.showVersion = true;
                break;
            case "-p":
            case "--prompt":
                options.prompt = next();
                break;
            case "--provider": {
                const value = next().toLowerCase();
                if (!isProviderId(value)) {
                    throw new Error(`Unknown provider: ${value}. Choose one of: ${PROVIDER_ORDER.join(", ")}`);
                }
                options.provider = value;
                break;
            }
            case "-m":
            case "--model":
                options.model = next();
                break;
            case "--cwd":
                options.cwd = next();
                break;
            case "--yolo":
            case "--yes":
                options.autoApprove = true;
                break;
            default:
                if (arg.startsWith("-")) {
                    throw new Error(`Unknown option: ${arg}`);
                }
                positional.push(arg);
                break;
        }
    }
    if (!options.prompt && positional.length > 0) {
        options.prompt = positional.join(" ");
    }
    return options;
}
function normalizeWorkspace(input) {
    const resolved = path.resolve(input);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        throw new Error(`Workspace directory does not exist: ${resolved}`);
    }
    return resolved;
}
function keyStatus(config, provider) {
    if (config.apiKeys[provider]) {
        return "config";
    }
    if (envApiKey(provider)) {
        return "env";
    }
    return "missing";
}
function printHelp(ui) {
    ui.printBlock("Help", buildHelpText());
}
function printProviderList(ui, config, current) {
    const lines = PROVIDER_ORDER.map((id) => {
        const meta = PROVIDERS[id];
        const marker = id === current ? ui.green("●") : ui.gray("○");
        const status = keyStatus(config, id);
        const statusLabel = status === "missing" ? ui.yellow("key missing") : ui.green(status === "config" ? "key saved" : "key from env");
        return `${marker} ${meta.label.padEnd(15)} ${ui.cyan(id.padEnd(10))} ${meta.defaultModel.padEnd(28)} ${statusLabel}`;
    });
    ui.printBlock("Providers", lines.join("\n"));
    ui.line(`  ${ui.dim("Switch with /provider <name> · add a key with /key <provider> <api_key>")}`);
}
async function main() {
    let options;
    try {
        options = parseArgs(process.argv.slice(2));
    }
    catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
        return;
    }
    const ui = new TerminalUI();
    if (options.showVersion) {
        ui.line(`${APP_NAME} ${getAppVersion()}`);
        return;
    }
    if (options.showHelp) {
        printHelp(ui);
        return;
    }
    let workspace;
    try {
        workspace = normalizeWorkspace(options.cwd);
    }
    catch (error) {
        ui.printError(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
        return;
    }
    const loaded = await loadConfig();
    const config = loaded.config;
    let currentProvider = options.provider ?? detectProvider(config);
    let runtime = getRuntime(config, currentProvider, options.model);
    let autoApprove = options.autoApprove === true ? true : config.autoApprove;
    if (!options.prompt && process.stdin.isTTY && process.stdout.isTTY) {
        const tui = new Tui({ config, provider: currentProvider, runtime, workspace, autoApprove });
        await tui.run();
        return;
    }
    let skills = discoverSkills(workspace);
    const ctx = {
        root: workspace,
        allowOutside: config.allowOutsideWorkspace,
        autoApprove,
        extraRoots: skills.map((skill) => skill.directory),
        skills,
        confirm: async (description) => {
            const decision = await ui.confirm(description);
            if (decision === "always") {
                ui.printSuccess("Always Allow enabled for this conversation. Shell commands will run without confirmation.");
            }
            return decision;
        }
    };
    ui.printBanner();
    ui.printWelcome({
        provider: runtime.label,
        model: runtime.model,
        workspace,
        keySet: Boolean(runtime.apiKey),
        autoApprove
    });
    const agent = new Agent(runtime, workspace, ui, ctx);
    agent.setSkills(skills);
    let currentAbort = null;
    const runAgent = async (input) => {
        const controller = new AbortController();
        currentAbort = controller;
        ui.setBusy(true);
        try {
            await agent.send(input, controller.signal);
            return true;
        }
        catch (error) {
            ui.stopSpinner();
            const message = error instanceof Error ? error.message : String(error);
            if (controller.signal.aborted || message === "Request cancelled") {
                ui.printWarning("Cancelled");
            }
            else {
                ui.printError(message);
            }
            return false;
        }
        finally {
            ui.setBusy(false);
            if (currentAbort === controller) {
                currentAbort = null;
            }
        }
    };
    if (options.prompt) {
        ui.init();
        ui.setInterruptHandler(() => {
            currentAbort?.abort();
        });
        process.once("SIGINT", () => {
            currentAbort?.abort();
        });
        const ok = await runAgent(options.prompt);
        ui.close();
        if (!ok) {
            process.exitCode = 1;
        }
        return;
    }
    ui.init();
    ui.setInterruptHandler(() => {
        if (ui.hasPendingQuestion()) {
            currentAbort?.abort();
            ui.line();
            ui.close();
            return;
        }
        if (currentAbort) {
            ui.printWarning("Cancelling...");
            currentAbort.abort();
            return;
        }
        ui.line();
        ui.close();
    });
    let running = true;
    while (running && !ui.isClosed()) {
        const answer = await ui.ask(`\n${ui.promptString()}`);
        if (answer === null) {
            break;
        }
        const input = answer.trim();
        if (!input) {
            continue;
        }
        if (input.startsWith("/")) {
            const parts = input.slice(1).split(/\s+/);
            const command = parts[0].toLowerCase();
            const rest = parts.slice(1);
            switch (command) {
                case "exit":
                case "quit":
                    running = false;
                    break;
                case "help":
                    printHelp(ui);
                    break;
                case "clear": {
                    agent.clear();
                    ui.printSuccess("Conversation cleared");
                    break;
                }
                case "provider": {
                    if (rest.length === 0) {
                        printProviderList(ui, config, currentProvider);
                        break;
                    }
                    const target = rest[0].toLowerCase();
                    if (!isProviderId(target)) {
                        ui.printError(`Unknown provider: ${target}. Choose one of: ${PROVIDER_ORDER.join(", ")}`);
                        break;
                    }
                    currentProvider = target;
                    config.provider = target;
                    await saveConfig(config);
                    runtime = getRuntime(config, target);
                    agent.updateRuntime(runtime);
                    ui.printSuccess(`Switched to ${runtime.label} · ${runtime.model}`);
                    if (!runtime.apiKey) {
                        ui.printWarning(`No API key for ${runtime.label}. Set ${PROVIDERS[target].envKeys.join(" or ")} or run /key ${target} <api_key>.`);
                    }
                    break;
                }
                case "model": {
                    if (rest.length === 0) {
                        ui.printInfo(`Current model: ${runtime.model}`);
                        ui.printInfo(`Available: ${PROVIDERS[currentProvider].models.join(", ")}`);
                        break;
                    }
                    const model = rest.join(" ");
                    runtime = { ...runtime, model };
                    config.models[currentProvider] = model;
                    await saveConfig(config);
                    agent.updateRuntime(runtime);
                    ui.printSuccess(`Model set to ${model}`);
                    break;
                }
                case "models": {
                    const meta = PROVIDERS[currentProvider];
                    const lines = meta.models.map((model) => {
                        const marker = model === runtime.model ? ui.green("●") : ui.gray("○");
                        return `${marker} ${model}`;
                    });
                    ui.printBlock(`${meta.label} models`, lines.join("\n"));
                    break;
                }
                case "key": {
                    if (rest.length === 0) {
                        const lines = PROVIDER_ORDER.map((id) => {
                            const meta = PROVIDERS[id];
                            const key = resolveApiKey(config, id);
                            const source = key ? (config.apiKeys[id] ? "saved" : "env") : "missing";
                            return `${meta.label.padEnd(15)} ${ui.cyan(maskKey(key))} ${ui.dim(`(${source})`)}`;
                        });
                        ui.printBlock("API keys", lines.join("\n"));
                        ui.line(`  ${ui.dim("Set with /key <provider> <api_key>")}`);
                        break;
                    }
                    const target = rest[0].toLowerCase();
                    if (!isProviderId(target)) {
                        ui.printError(`Unknown provider: ${target}. Choose one of: ${PROVIDER_ORDER.join(", ")}`);
                        break;
                    }
                    const meta = PROVIDERS[target];
                    if (rest.length === 1) {
                        const key = resolveApiKey(config, target);
                        const source = key ? (config.apiKeys[target] ? "saved in config" : "environment") : "missing";
                        ui.printBlock(`${meta.label} API key`, [
                            `Status   ${key ? ui.green("configured") : ui.yellow("missing")} (${source})`,
                            `Key      ${maskKey(key)}`,
                            `Env vars ${meta.envKeys.join(", ")}`,
                            `Get key  ${meta.keyUrl}`
                        ].join("\n"));
                        break;
                    }
                    const newKey = rest.slice(1).join(" ").trim();
                    if (!newKey) {
                        ui.printError("API key is empty");
                        break;
                    }
                    config.apiKeys[target] = newKey;
                    await saveConfig(config);
                    if (target === currentProvider) {
                        runtime = { ...runtime, apiKey: newKey };
                        agent.updateRuntime(runtime);
                    }
                    ui.printSuccess(`Saved API key for ${meta.label} (${maskKey(newKey)})`);
                    break;
                }
                case "config":
                case "settings": {
                    const meta = PROVIDERS[currentProvider];
                    const key = resolveApiKey(config, currentProvider);
                    const source = key ? (config.apiKeys[currentProvider] ? "config" : "env") : "missing";
                    ui.printBlock("Configuration", [
                        `Provider   ${meta.label} (${currentProvider})`,
                        `Model      ${runtime.model}`,
                        `Base URL   ${runtime.baseUrl}`,
                        `API key    ${maskKey(key)} (${source})`,
                        `Workspace  ${workspace}`,
                        `Approve    ${ctx.autoApprove ? "auto" : "confirm"}`,
                        `Thinking   ${runtime.thinking ? "enabled" : "disabled"}`,
                        `Skills     ${skills.length} loaded`,
                        `Config     ${CONFIG_FILE}`
                    ].join("\n"));
                    break;
                }
                case "skills": {
                    if (skills.length === 0) {
                        ui.printBlock("Skills", [
                            "No skills installed.",
                            "",
                            "Skill directories:",
                            ...formatSkillDirectories(workspace).map((directory) => `  ${directory}`),
                            "",
                            "Create <directory>/<name>/SKILL.md with YAML frontmatter:",
                            "  ---",
                            "  name: my-skill",
                            "  description: When and how to use this skill",
                            "  ---"
                        ].join("\n"));
                        break;
                    }
                    const lines = skills.map((skill) => {
                        const description = skill.description.length > 100 ? `${skill.description.slice(0, 97)}...` : skill.description;
                        return `${skill.name.padEnd(22)} ${description}\n${" ".repeat(23)}${skill.filePath}`;
                    });
                    ui.printBlock(`Skills (${skills.length})`, lines.join("\n"));
                    break;
                }
                case "sys":
                    ui.printBlock("System", formatSystemInfo(gatherSystemInfo(workspace)));
                    break;
                case "tools": {
                    const lines = TOOL_DEFS.map((tool) => `${tool.name.padEnd(18)} ${tool.description.split(".")[0]}`);
                    ui.printBlock(`Tools (${TOOL_DEFS.length})`, lines.join("\n"));
                    break;
                }
                case "cwd": {
                    if (rest.length === 0) {
                        ui.printInfo(`Workspace: ${workspace}`);
                        break;
                    }
                    const target = path.resolve(workspace, rest.join(" "));
                    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
                        ui.printError(`Directory does not exist: ${target}`);
                        break;
                    }
                    workspace = target;
                    agent.setWorkspace(workspace);
                    ctx.root = workspace;
                    skills = discoverSkills(workspace);
                    ctx.skills = skills;
                    ctx.extraRoots = skills.map((skill) => skill.directory);
                    agent.setSkills(skills);
                    ui.printSuccess(`Workspace changed to ${workspace} · ${skills.length} skills loaded`);
                    break;
                }
                case "auto": {
                    autoApprove = !autoApprove;
                    config.autoApprove = autoApprove;
                    ctx.autoApprove = autoApprove;
                    await saveConfig(config);
                    ui.printSuccess(`Command auto-approve ${autoApprove ? "enabled" : "disabled"}`);
                    break;
                }
                case "think": {
                    config.thinking = !runtime.thinking;
                    runtime = getRuntime(config, currentProvider, runtime.model);
                    agent.updateRuntime(runtime);
                    await saveConfig(config);
                    ui.printSuccess(`Thinking ${runtime.thinking ? "enabled" : "disabled"}`);
                    break;
                }
                case "logo":
                    ui.printBanner();
                    break;
                case "version":
                    ui.printInfo(`${APP_NAME} ${getAppVersion()} · ${DEVELOPER} · ${GITHUB_URL}`);
                    break;
                default:
                    ui.printError(`Unknown command: /${command}. Type /help for the command list.`);
                    break;
            }
            continue;
        }
        await runAgent(input);
        ui.line();
    }
    ui.line();
    ui.close();
}
main().catch((error) => {
    process.stderr.write(`${APP_NAME} failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
});
