import fs from "node:fs";
import path from "node:path";
import { Agent } from "./agent.js";
import { getRuntime, maskKey, resolveApiKey, saveConfig } from "./config.js";
import { APP_NAME, CONFIG_FILE, DEVELOPER, GITHUB_URL } from "./constants.js";
import { getAppVersion } from "./version.js";
import { createConversationId, deleteConversation, listConversations, loadConversation, saveConversation } from "./conversations.js";
import { LOGO_FULL, LOGO_SMALL } from "./logo.js";
import { chat, isProviderId, PROVIDER_ORDER, PROVIDERS } from "./providers.js";
import { discoverSkills, findSkill, formatSkillDirectories, readSkillContent } from "./skills.js";
import { formatSystemInfo, gatherSystemInfo } from "./system.js";
import { TOOL_DEFS } from "./tools.js";
const COMMANDS = [
    { name: "/help", description: "Show help, keys, mouse controls" },
    { name: "/provider", description: "Switch AI provider" },
    { name: "/model", description: "Switch model" },
    { name: "/models", description: "List models for the current provider" },
    { name: "/key", description: "Show or save API keys" },
    { name: "/config", description: "Show active configuration" },
    { name: "/new", description: "Start a new conversation" },
    { name: "/chats", description: "Open saved conversation history" },
    { name: "/sys", description: "Show system information" },
    { name: "/tools", description: "List agent tools" },
    { name: "/cwd", description: "Show or change workspace directory" },
    { name: "/auto", description: "Toggle shell command auto-approve" },
    { name: "/think", description: "Toggle model thinking and reasoning display" },
    { name: "/settings", description: "Open the settings page" },
    { name: "/skills", description: "List or inspect available skills" },
    { name: "/logo", description: "Show the ZynoxCode banner" },
    { name: "/version", description: "Show version and links" },
    { name: "/exit", description: "Exit ZynoxCode" }
];
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}
function charWidth(ch) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp === 0) {
        return 0;
    }
    if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) {
        return 0;
    }
    const combining = (cp >= 0x0300 && cp <= 0x036f) ||
        (cp >= 0x1ab0 && cp <= 0x1aff) ||
        (cp >= 0x20d0 && cp <= 0x20ff) ||
        (cp >= 0xfe20 && cp <= 0xfe2f) ||
        cp === 0x200d ||
        (cp >= 0xfe00 && cp <= 0xfe0f);
    if (combining) {
        return 0;
    }
    const wide = (cp >= 0x1100 && cp <= 0x115f) ||
        (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
        (cp >= 0xac00 && cp <= 0xd7a3) ||
        (cp >= 0xf900 && cp <= 0xfaff) ||
        (cp >= 0xfe10 && cp <= 0xfe19) ||
        (cp >= 0xfe30 && cp <= 0xfe6f) ||
        (cp >= 0xff00 && cp <= 0xff60) ||
        (cp >= 0xffe0 && cp <= 0xffe6) ||
        (cp >= 0x1f300 && cp <= 0x1f64f) ||
        (cp >= 0x1f900 && cp <= 0x1f9ff) ||
        (cp >= 0x20000 && cp <= 0x3fffd);
    return wide ? 2 : 1;
}
function hexToRgb(hex) {
    const value = hex.replace("#", "");
    return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}
function mixHex(a, b, t) {
    const [r1, g1, b1] = hexToRgb(a);
    const [r2, g2, b2] = hexToRgb(b);
    return [Math.round(r1 + (r2 - r1) * t), Math.round(g1 + (g2 - g1) * t), Math.round(b1 + (b2 - b1) * t)];
}
export class Tui {
    colorEnabled;
    trueColor;
    width;
    height;
    grid = [];
    styleCache = new WeakMap();
    s = {};
    config;
    currentProvider;
    runtime;
    workspace;
    autoApprove;
    skills = [];
    conversationId = createConversationId();
    conversationTitle = "";
    conversationCreatedAt = new Date().toISOString();
    ctx;
    agent;
    transcript = [];
    nextBlockId = 1;
    totalLines = 0;
    scrollTop = 0;
    followBottom = true;
    hitRegions = [];
    inputChars = [];
    cursor = 0;
    paletteIndex = 0;
    history = [];
    historyIndex = -1;
    historyDraft = "";
    busy = false;
    sessionAlwaysAllow = false;
    abortController = null;
    spinnerActive = false;
    spinnerLabel = "";
    spinnerFrame = 0;
    spinnerStarted = 0;
    thinkingBlockId = null;
    responseBlockId = null;
    streamLabel = "";
    modal = null;
    drag = null;
    titleAbort = null;
    inputBuffer = "";
    escTimer = null;
    tickTimer = null;
    renderTimer = null;
    cleanedUp = false;
    closed = false;
    resolveRun = null;
    onData = (data) => {
        this.handleData(data);
    };
    onResize = () => {
        this.width = process.stdout.columns && process.stdout.columns > 0 ? process.stdout.columns : 80;
        this.height = process.stdout.rows && process.stdout.rows > 0 ? process.stdout.rows : 24;
        this.render();
    };
    onSignal = () => {
        this.exit();
    };
    constructor(options) {
        this.config = options.config;
        this.currentProvider = options.provider;
        this.runtime = options.runtime;
        this.workspace = options.workspace;
        this.autoApprove = options.autoApprove;
        this.width = process.stdout.columns && process.stdout.columns > 0 ? process.stdout.columns : 80;
        this.height = process.stdout.rows && process.stdout.rows > 0 ? process.stdout.rows : 24;
        const force = process.env.FORCE_COLOR;
        this.colorEnabled = force !== undefined ? force !== "0" : !process.env.NO_COLOR;
        const colorTerm = (process.env.COLORTERM ?? "").toLowerCase();
        this.trueColor = this.colorEnabled && (colorTerm.includes("truecolor") || colorTerm.includes("24bit"));
        this.s = this.buildStyles();
        this.skills = discoverSkills(this.workspace);
        this.ctx = {
            root: this.workspace,
            allowOutside: this.config.allowOutsideWorkspace,
            autoApprove: this.autoApprove || this.sessionAlwaysAllow,
            extraRoots: this.skills.map((skill) => skill.directory),
            skills: this.skills,
            confirm: (description) => this.confirm(description)
        };
        this.agent = new Agent(this.runtime, this.workspace, this, this.ctx);
        this.agent.setSkills(this.skills);
        this.transcript.push(this.makeBlock({ kind: "banner" }));
    }
    fg(hex, fallback) {
        if (!this.trueColor) {
            return fallback;
        }
        const [r, g, b] = hexToRgb(hex);
        return `38;2;${r};${g};${b}`;
    }
    bg(hex, fallback) {
        if (!this.trueColor) {
            return fallback;
        }
        const [r, g, b] = hexToRgb(hex);
        return `48;2;${r};${g};${b}`;
    }
    buildStyles() {
        const darkBg = this.bg("#0f172a", "48;5;235");
        const panelBg = this.bg("#1e293b", "48;5;236");
        const selectBg = this.bg("#334155", "48;5;240");
        return {
            bold: { bold: true },
            dim: { dim: true },
            white: { fg: "37" },
            gray: { fg: "90" },
            red: { fg: "31" },
            green: { fg: "32" },
            yellow: { fg: "33" },
            blue: { fg: "34" },
            magenta: { fg: "35" },
            cyan: { fg: "36" },
            accent: { fg: this.fg("#38bdf8", "36"), bold: true },
            accent2: { fg: this.fg("#c084fc", "35"), bold: true },
            strong: { fg: this.fg("#f8fafc", "97"), bold: true },
            heading: { fg: this.fg("#a5b4fc", "35"), bold: true },
            inlineCode: { fg: this.fg("#7dd3fc", "36") },
            code: { fg: this.fg("#e2e8f0", "37") },
            codeBorder: { fg: this.fg("#475569", "90") },
            link: { fg: this.fg("#60a5fa", "34"), underline: true },
            border: { fg: this.fg("#334155", "90") },
            borderTitle: { fg: this.fg("#94a3b8", "37"), bold: true },
            headerLine: { fg: this.fg("#334155", "90") },
            pill: { fg: this.fg("#e0f2fe", "37"), bg: panelBg, bold: true },
            pillActive: { fg: this.fg("#052e16", "30"), bg: this.bg("#4ade80", "48;5;40"), bold: true },
            pillWarn: { fg: this.fg("#422006", "30"), bg: this.bg("#facc15", "48;5;226"), bold: true },
            workspaceTag: { fg: this.fg("#cbd5e1", "37"), bg: panelBg, bold: true },
            chatTag: { fg: this.fg("#f5d0fe", "97"), bg: this.bg("#4c1d95", "48;5;54"), bold: true },
            modalBg: { fg: this.fg("#e2e8f0", "37"), bg: darkBg },
            modalText: { fg: this.fg("#e2e8f0", "37"), bg: darkBg },
            modalDim: { fg: this.fg("#94a3b8", "90"), bg: darkBg },
            modalBorder: { fg: this.fg("#38bdf8", "36"), bg: darkBg },
            modalTitle: { fg: this.fg("#e0f2fe", "97"), bg: darkBg, bold: true },
            selectedRow: { fg: this.fg("#f8fafc", "97"), bg: selectBg, bold: true },
            button: { fg: this.fg("#f8fafc", "97"), bg: selectBg, bold: true },
            buttonPrimary: { fg: this.fg("#052e16", "30"), bg: this.bg("#4ade80", "48;5;40"), bold: true },
            buttonAlways: { fg: this.fg("#082f49", "30"), bg: this.bg("#38bdf8", "48;5;39"), bold: true },
            buttonDanger: { fg: this.fg("#450a0a", "37"), bg: this.bg("#f87171", "48;5;203"), bold: true },
            paletteBg: { fg: this.fg("#e2e8f0", "37"), bg: darkBg },
            paletteBorder: { fg: this.fg("#38bdf8", "36"), bg: darkBg },
            paletteTitle: { fg: this.fg("#e0f2fe", "97"), bg: darkBg, bold: true },
            paletteSelected: { fg: this.fg("#f8fafc", "97"), bg: selectBg, bold: true },
            userLabel: { fg: "35", bold: true },
            botLabel: { fg: "36", bold: true },
            thinkingHeader: { fg: this.fg("#c084fc", "35"), bold: true },
            thinkingText: { fg: this.fg("#94a3b8", "90"), italic: true },
            tool: { fg: "33", bold: true },
            toolOk: { fg: "32" },
            toolErr: { fg: "31" },
            diffAdd: { fg: this.fg("#4ade80", "32") },
            diffDel: { fg: this.fg("#f87171", "31") },
            diffHunk: { fg: this.fg("#38bdf8", "36") },
            cursor: { reverse: true },
            scrollThumb: { fg: "36", bold: true },
            scrollTrack: { fg: "90" },
            inputPrompt: { fg: "36", bold: true },
            inputText: { fg: this.fg("#f8fafc", "97") },
            placeholder: { fg: this.fg("#64748b", "90") }
        };
    }
    makeBlock(partial) {
        return {
            id: this.nextBlockId++,
            version: 1,
            ...partial,
            kind: partial.kind
        };
    }
    async run() {
        return new Promise((resolve) => {
            this.resolveRun = resolve;
            this.setupTerminal();
            this.render();
            this.tickTimer = setInterval(() => {
                if (this.closed) {
                    return;
                }
                if (this.spinnerActive) {
                    this.spinnerFrame = (this.spinnerFrame + 1) % SPINNER_FRAMES.length;
                    this.render();
                }
            }, 90);
        });
    }
    setupTerminal() {
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", this.onData);
        process.stdout.on("resize", this.onResize);
        process.on("SIGTERM", this.onSignal);
        process.on("SIGINT", this.onSignal);
        process.once("exit", () => {
            if (!this.cleanedUp) {
                this.restoreTerminal();
            }
        });
        process.stdout.write("\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1002h\x1b[?1006h\x1b[2J\x1b[H");
    }
    restoreTerminal() {
        process.stdout.write("\x1b[?1002l\x1b[?1000l\x1b[?1006l\x1b[?25h\x1b[?1049l");
    }
    cleanup() {
        if (this.cleanedUp) {
            return;
        }
        this.cleanedUp = true;
        this.closed = true;
        if (this.tickTimer) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
        }
        if (this.escTimer) {
            clearTimeout(this.escTimer);
            this.escTimer = null;
        }
        if (this.renderTimer) {
            clearTimeout(this.renderTimer);
            this.renderTimer = null;
        }
        process.stdin.removeListener("data", this.onData);
        process.stdout.removeListener("resize", this.onResize);
        process.removeListener("SIGTERM", this.onSignal);
        process.removeListener("SIGINT", this.onSignal);
        if (this.modal?.resolve) {
            const resolve = this.modal.resolve;
            this.modal = null;
            resolve("no");
        }
        if (this.abortController) {
            this.abortController.abort();
            this.abortController = null;
        }
        if (this.titleAbort) {
            this.titleAbort.abort();
            this.titleAbort = null;
        }
        try {
            process.stdin.setRawMode(false);
        }
        catch {
            // ignore
        }
        process.stdin.pause();
        this.restoreTerminal();
    }
    exit() {
        if (this.cleanedUp) {
            return;
        }
        this.persistConversation();
        this.cleanup();
        if (this.resolveRun) {
            const resolve = this.resolveRun;
            this.resolveRun = null;
            resolve();
        }
    }
    layout() {
        const statusRow = this.height - 1;
        const inputTop = Math.max(4, this.height - 4);
        const transcriptRows = Math.max(0, inputTop - 2);
        const contentWidth = Math.max(10, this.width - 3);
        const scrollbarCol = this.width - 1;
        return { inputTop, transcriptRows, statusRow, contentWidth, scrollbarCol };
    }
    stylePrefix(style) {
        if (!style || !this.colorEnabled) {
            return "";
        }
        const cached = this.styleCache.get(style);
        if (cached !== undefined) {
            return cached;
        }
        const parts = [];
        if (style.bold) {
            parts.push("1");
        }
        if (style.dim) {
            parts.push("2");
        }
        if (style.italic) {
            parts.push("3");
        }
        if (style.underline) {
            parts.push("4");
        }
        if (style.reverse) {
            parts.push("7");
        }
        if (style.fg) {
            parts.push(style.fg);
        }
        if (style.bg) {
            parts.push(style.bg);
        }
        const prefix = parts.length > 0 ? `\x1b[${parts.join(";")}m` : "";
        this.styleCache.set(style, prefix);
        return prefix;
    }
    mergeStyles(base, style) {
        if (!style) {
            return base;
        }
        const merged = {
            fg: style.fg ?? base.fg,
            bg: style.bg ?? base.bg,
            bold: style.bold ?? base.bold,
            dim: style.dim ?? base.dim,
            italic: style.italic ?? base.italic,
            underline: style.underline ?? base.underline,
            reverse: style.reverse ?? base.reverse
        };
        return merged;
    }
    setCell(row, col, ch, style) {
        if (row < 0 || row >= this.height || col < 0 || col >= this.width) {
            return;
        }
        const gridRow = this.grid[row];
        if (!gridRow) {
            return;
        }
        const existing = gridRow[col];
        if (existing?.cont && col - 1 >= 0) {
            gridRow[col - 1] = { ch: " ", style: existing.style };
        }
        if (col + 1 < this.width && gridRow[col + 1]?.cont) {
            gridRow[col + 1] = { ch: " ", style: gridRow[col + 1].style };
        }
        gridRow[col] = { ch, style };
    }
    putChar(row, col, ch, style) {
        if (row < 0 || row >= this.height || col < 0 || col >= this.width) {
            return 0;
        }
        const w = charWidth(ch);
        if (w === 0) {
            if (col - 1 >= 0) {
                const prev = this.grid[row][col - 1];
                if (prev) {
                    prev.ch += ch;
                }
            }
            return 0;
        }
        if (col + w > this.width) {
            return 0;
        }
        this.setCell(row, col, ch, style);
        if (w === 2) {
            this.setCell(row, col + 1, "", style);
            const cell = this.grid[row]?.[col + 1];
            if (cell) {
                cell.cont = true;
            }
        }
        return w;
    }
    fillRect(row, col, w, h, style) {
        for (let y = row; y < row + h; y += 1) {
            if (y < 0 || y >= this.height) {
                continue;
            }
            const gridRow = this.grid[y];
            if (col > 0 && col < this.width && gridRow[col]?.cont) {
                gridRow[col - 1] = { ch: " ", style: gridRow[col - 1].style };
            }
            const right = col + w;
            if (right - 1 >= 0 && right - 1 < this.width) {
                const last = gridRow[right - 1];
                if (last && !last.cont && right < this.width && gridRow[right]?.cont) {
                    gridRow[right] = { ch: " ", style: gridRow[right].style };
                }
            }
            for (let x = col; x < col + w; x += 1) {
                if (x < 0 || x >= this.width) {
                    continue;
                }
                gridRow[x] = { ch: " ", style };
            }
        }
    }
    drawText(row, col, text, style, maxWidth = Number.MAX_SAFE_INTEGER) {
        let x = col;
        let used = 0;
        for (const ch of Array.from(text)) {
            if (ch === "\n" || ch === "\r") {
                break;
            }
            const w = charWidth(ch);
            if (w === 0) {
                this.putChar(row, x, ch, style);
                continue;
            }
            if (used + w > maxWidth) {
                break;
            }
            if (x + w > this.width) {
                break;
            }
            this.putChar(row, x, ch, style);
            x += w;
            used += w;
        }
        return used;
    }
    drawSpans(row, col, spans, maxWidth = Number.MAX_SAFE_INTEGER, base) {
        let x = col;
        let used = 0;
        for (const span of spans) {
            const style = base ? this.mergeStyles(base, span.style) : span.style;
            for (const ch of Array.from(span.text)) {
                if (ch === "\n" || ch === "\r") {
                    continue;
                }
                const w = charWidth(ch);
                if (w === 0) {
                    this.putChar(row, x, ch, style);
                    continue;
                }
                if (used + w > maxWidth) {
                    return used;
                }
                if (x + w > this.width) {
                    return used;
                }
                if (ch === "\t") {
                    continue;
                }
                this.putChar(row, x, ch, style);
                x += w;
                used += w;
            }
        }
        return used;
    }
    spansWidth(spans) {
        let width = 0;
        for (const span of spans) {
            for (const ch of Array.from(span.text)) {
                if (ch === "\n" || ch === "\r") {
                    continue;
                }
                width += charWidth(ch);
            }
        }
        return width;
    }
    textWidth(text) {
        let width = 0;
        for (const ch of Array.from(text)) {
            width += charWidth(ch);
        }
        return width;
    }
    truncateText(text, maxWidth) {
        if (maxWidth <= 0) {
            return "";
        }
        if (this.textWidth(text) <= maxWidth) {
            return text;
        }
        let result = "";
        let used = 0;
        const chars = Array.from(text);
        for (const ch of chars) {
            const w = charWidth(ch);
            if (used + w > maxWidth - 1) {
                break;
            }
            result += ch;
            used += w;
        }
        return `${result}…`;
    }
    drawBox(top, left, w, h, borderStyle, title, titleMaxWidth) {
        if (w < 2 || h < 2) {
            return;
        }
        const drawChar = (row, col, ch) => {
            this.putChar(row, col, ch, borderStyle);
        };
        drawChar(top, left, "╭");
        drawChar(top, left + w - 1, "╮");
        drawChar(top + h - 1, left, "╰");
        drawChar(top + h - 1, left + w - 1, "╯");
        for (let x = left + 1; x < left + w - 1; x += 1) {
            drawChar(top, x, "─");
            drawChar(top + h - 1, x, "─");
        }
        for (let y = top + 1; y < top + h - 1; y += 1) {
            drawChar(y, left, "│");
            drawChar(y, left + w - 1, "│");
        }
        if (title && title.length > 0) {
            const max = titleMaxWidth ?? w - 4;
            this.drawSpans(top, left + 2, title, Math.max(0, max), borderStyle);
        }
    }
    gradientSpans(text) {
        if (!this.colorEnabled) {
            return [{ text }];
        }
        if (!this.trueColor) {
            return [{ text, style: this.s.cyan }];
        }
        const chars = Array.from(text);
        const n = Math.max(1, chars.length - 1);
        return chars.map((ch, index) => {
            const t = index / n;
            let rgb;
            if (t < 0.5) {
                rgb = mixHex("#38bdf8", "#818cf8", t * 2);
            }
            else {
                rgb = mixHex("#818cf8", "#c084fc", (t - 0.5) * 2);
            }
            return { text: ch, style: { fg: `38;2;${rgb[0]};${rgb[1]};${rgb[2]}`, bold: true } };
        });
    }
    wrapSpans(spans, width) {
        const maxW = Math.max(1, width);
        const glyphs = [];
        for (const span of spans) {
            for (const ch of Array.from(span.text)) {
                if (ch === "\n") {
                    glyphs.push({ ch: "", w: 0, style: span.style, newline: true });
                    continue;
                }
                if (ch === "\r") {
                    continue;
                }
                if (ch === "\t") {
                    glyphs.push({ ch: " ", w: 1, style: span.style });
                    glyphs.push({ ch: " ", w: 1, style: span.style });
                    continue;
                }
                glyphs.push({ ch, w: charWidth(ch), style: span.style });
            }
        }
        const toSpans = (line) => {
            const out = [];
            for (const glyph of line) {
                if (glyph.newline) {
                    continue;
                }
                const last = out[out.length - 1];
                if (last && last.style === glyph.style) {
                    last.text += glyph.ch;
                }
                else {
                    out.push({ text: glyph.ch, style: glyph.style });
                }
            }
            return out;
        };
        const lines = [];
        let line = [];
        let lineWidth = 0;
        let lastSpace = -1;
        const pushLine = () => {
            lines.push(toSpans(line));
            line = [];
            lineWidth = 0;
            lastSpace = -1;
        };
        for (const glyph of glyphs) {
            if (glyph.newline) {
                pushLine();
                continue;
            }
            if (glyph.w === 0) {
                line.push(glyph);
                continue;
            }
            if (lineWidth + glyph.w > maxW && line.length > 0) {
                if (lastSpace > 0 && lastSpace < line.length) {
                    const carry = line.slice(lastSpace + 1);
                    const head = line.slice(0, lastSpace);
                    lines.push(toSpans(head));
                    line = carry;
                    lineWidth = carry.reduce((sum, item) => sum + item.w, 0);
                    lastSpace = -1;
                    for (let index = 0; index < line.length; index += 1) {
                        if (line[index].ch === " ") {
                            lastSpace = index;
                        }
                    }
                }
                else {
                    pushLine();
                }
            }
            line.push(glyph);
            lineWidth += glyph.w;
            if (glyph.ch === " ") {
                lastSpace = line.length - 1;
            }
        }
        if (line.length > 0 || lines.length === 0) {
            lines.push(toSpans(line));
        }
        return lines;
    }
    wrapWith(spans, width, firstPrefix, continuationPrefix) {
        const prefixWidth = Math.max(this.spansWidth(firstPrefix), this.spansWidth(continuationPrefix));
        const innerWidth = Math.max(8, width - prefixWidth);
        const wrapped = this.wrapSpans(spans, innerWidth);
        return wrapped.map((lineSpans, index) => [
            ...(index === 0 ? firstPrefix : continuationPrefix),
            ...lineSpans
        ]);
    }
    parseInline(text, baseStyle) {
        const spans = [];
        const parts = text.split(/(`[^`]+`)/g);
        for (const part of parts) {
            if (part.length >= 2 && part.startsWith("`") && part.endsWith("`")) {
                spans.push({ text: part.slice(1, -1), style: this.s.inlineCode });
                continue;
            }
            const pattern = /(\*\*[^*]+\*\*|__[^_]+__|\[[^\]]+\]\([^)]+\))/g;
            let lastIndex = 0;
            let match;
            while ((match = pattern.exec(part)) !== null) {
                if (match.index > lastIndex) {
                    spans.push({ text: part.slice(lastIndex, match.index), style: baseStyle });
                }
                const token = match[0];
                if (token.startsWith("**") || token.startsWith("__")) {
                    spans.push({ text: token.slice(2, -2), style: this.s.strong });
                }
                else {
                    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
                    if (linkMatch) {
                        spans.push({ text: linkMatch[1], style: this.s.link });
                        spans.push({ text: ` ${linkMatch[2]}`, style: this.s.gray });
                    }
                }
                lastIndex = match.index + token.length;
            }
            if (lastIndex < part.length) {
                spans.push({ text: part.slice(lastIndex), style: baseStyle });
            }
        }
        return spans;
    }
    markdownLines(text, width, indent) {
        const result = [];
        const base = " ".repeat(indent);
        const contentWidth = Math.max(10, width - indent);
        const bodyStyle = this.s.white;
        const lines = text.replace(/\r\n/g, "\n").split("\n");
        let inFence = false;
        let fenceLanguage = "";
        let fenceLines = [];
        const flushFence = () => {
            const header = [{ text: `${base}╭─`, style: this.s.codeBorder }];
            if (fenceLanguage) {
                header.push({ text: ` ${fenceLanguage}`, style: this.s.gray });
            }
            result.push(header);
            const innerWidth = Math.max(5, contentWidth - 2);
            for (const rawLine of fenceLines) {
                const wrapped = this.wrapSpans([{ text: rawLine.length > 0 ? rawLine : " ", style: this.s.code }], innerWidth);
                for (const lineSpans of wrapped) {
                    result.push([{ text: `${base}│ `, style: this.s.codeBorder }, ...lineSpans]);
                }
            }
            result.push([{ text: `${base}╰─`, style: this.s.codeBorder }]);
        };
        for (const rawLine of lines) {
            const expanded = rawLine.replace(/\t/g, "  ");
            const trimmed = expanded.trimStart();
            if (trimmed.startsWith("```")) {
                if (inFence) {
                    flushFence();
                    inFence = false;
                    fenceLanguage = "";
                    fenceLines = [];
                }
                else {
                    inFence = true;
                    fenceLanguage = trimmed.slice(3).trim();
                    fenceLines = [];
                }
                continue;
            }
            if (inFence) {
                fenceLines.push(expanded);
                continue;
            }
            if (!expanded.trim()) {
                result.push([]);
                continue;
            }
            const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
            if (heading) {
                const wrapped = this.wrapSpans(this.parseInline(heading[2], this.s.heading), contentWidth - 2);
                for (const lineSpans of wrapped) {
                    result.push([{ text: `${base}`, style: bodyStyle }, ...lineSpans]);
                }
                continue;
            }
            if (/^(---+|\*\*\*+|___+)$/.test(trimmed)) {
                result.push([{ text: `${base}${"─".repeat(Math.min(24, contentWidth))}`, style: this.s.codeBorder }]);
                continue;
            }
            const bullet = trimmed.match(/^([-*+]|\d+\.)\s+(.*)$/);
            if (bullet) {
                const marker = bullet[1].match(/^\d+$/) ? `${bullet[1]}` : "•";
                const wrapped = this.wrapSpans(this.parseInline(bullet[2], bodyStyle), Math.max(8, contentWidth - 2));
                wrapped.forEach((lineSpans, index) => {
                    result.push([
                        { text: index === 0 ? `${base}${marker} ` : `${base}  `, style: this.s.cyan },
                        ...lineSpans
                    ]);
                });
                continue;
            }
            if (trimmed.startsWith(">")) {
                const wrapped = this.wrapSpans(this.parseInline(trimmed.replace(/^>\s?/, ""), this.s.gray), Math.max(8, contentWidth - 2));
                for (const lineSpans of wrapped) {
                    result.push([{ text: `${base}│ `, style: this.s.gray }, ...lineSpans]);
                }
                continue;
            }
            const wrapped = this.wrapSpans(this.parseInline(expanded, bodyStyle), contentWidth);
            for (const lineSpans of wrapped) {
                result.push(lineSpans);
            }
        }
        if (inFence) {
            flushFence();
        }
        return result;
    }
    bannerLines(width) {
        const lines = [];
        const logo = width >= LOGO_FULL[0].length ? LOGO_FULL : LOGO_SMALL;
        for (const rawLine of logo) {
            lines.push({ spans: this.gradientSpans(rawLine.replace(/\s+$/, "")) });
        }
        lines.push({ spans: [] });
        lines.push({ spans: [{ text: `  ${GITHUB_URL}`, style: this.s.link }] });
        lines.push({ spans: [] });
        const key = this.runtime.apiKey ? this.s.green : this.s.yellow;
        lines.push({
            spans: [
                { text: "  Provider  ", style: this.s.dim },
                { text: this.runtime.label, style: this.s.cyan },
                { text: "   Model  ", style: this.s.dim },
                { text: this.runtime.model, style: this.s.accent2 },
                { text: "   Key  ", style: this.s.dim },
                { text: this.runtime.apiKey ? "configured" : "missing", style: key }
            ]
        });
        lines.push({
            spans: [
                { text: "  Workspace  ", style: this.s.dim },
                { text: this.workspace, style: this.s.white }
            ]
        });
        lines.push({
            spans: [
                { text: "  Skills  ", style: this.s.dim },
                {
                    text: this.skills.length > 0 ? `${this.skills.length} loaded` : "none installed",
                    style: this.skills.length > 0 ? this.s.cyan : this.s.dim
                },
                { text: "  · /skills to inspect · /settings to manage", style: this.s.dim }
            ]
        });
        if (!this.runtime.apiKey) {
            lines.push({
                spans: [
                    {
                        text: `  No API key for ${this.runtime.label}. Open the provider picker in the header or run /key ${this.currentProvider} <api_key>.`,
                        style: this.s.yellow
                    }
                ]
            });
        }
        lines.push({ spans: [] });
        const tips = this.wrapWith([
            {
                text: "Type a request and press Enter. Click the header controls for provider, model, auto-approve, thinking, settings, help, and new chat. Scroll with the mouse wheel, drag the transcript, or drag the scrollbar. Type / for the command palette.",
                style: this.s.dim
            }
        ], width, [{ text: "  Tips  ", style: this.s.magenta }], [{ text: "        ", style: this.s.dim }]);
        for (const lineSpans of tips) {
            lines.push({ spans: lineSpans });
        }
        lines.push({ spans: [] });
        return lines;
    }
    getBlockLines(block, width) {
        if (block.cache && block.cache.width === width && block.cache.version === block.version) {
            return block.cache.lines;
        }
        const contentWidth = Math.max(12, width);
        const lines = [];
        if (block.kind === "banner") {
            lines.push(...this.bannerLines(contentWidth));
        }
        else if (block.kind === "user") {
            lines.push({ spans: [] });
            lines.push({ spans: [{ text: "  ● You", style: this.s.userLabel }] });
            const textLines = (block.text ?? "").replace(/\r\n/g, "\n").split("\n");
            for (const raw of textLines) {
                const expanded = raw.replace(/\t/g, "  ");
                const wrapped = this.wrapWith([{ text: expanded.length > 0 ? expanded : " ", style: this.s.white }], contentWidth, [{ text: "  ", style: undefined }], [{ text: "  ", style: undefined }]);
                for (const lineSpans of wrapped) {
                    lines.push({ spans: lineSpans });
                }
            }
        }
        else if (block.kind === "thinking") {
            lines.push({ spans: [] });
            const text = block.text ?? "";
            const expanded = block.expanded === true;
            lines.push({
                spans: [
                    { text: "  ", style: undefined },
                    { text: "✻ ", style: this.s.thinkingHeader },
                    { text: "Thinking", style: this.s.thinkingHeader },
                    {
                        text: expanded
                            ? ` ▾ · ${text.length} chars · click to collapse`
                            : ` ▸ · ${text.length} chars · click to expand`,
                        style: this.s.dim
                    }
                ],
                clickableBlock: block.id
            });
            if (expanded && text.trim()) {
                const rawLines = text.replace(/\r\n/g, "\n").split("\n");
                const limit = 2000;
                const shown = rawLines.slice(0, limit);
                for (const raw of shown) {
                    const wrapped = this.wrapWith([{ text: raw.length > 0 ? raw : " ", style: this.s.thinkingText }], contentWidth, [{ text: "    ", style: undefined }], [{ text: "    ", style: undefined }]);
                    for (const lineSpans of wrapped) {
                        lines.push({ spans: lineSpans, clickableBlock: block.id });
                    }
                }
                if (rawLines.length > limit) {
                    lines.push({
                        spans: [{ text: `    … ${rawLines.length - limit} more thinking lines`, style: this.s.dim }],
                        clickableBlock: block.id
                    });
                }
            }
        }
        else if (block.kind === "assistant") {
            lines.push({ spans: [] });
            lines.push({
                spans: [
                    { text: `  ● ${APP_NAME}`, style: this.s.botLabel },
                    { text: ` · ${block.label ?? ""}`, style: this.s.dim }
                ]
            });
            const md = this.markdownLines(block.text ?? "", contentWidth, 2);
            for (const spans of md) {
                lines.push({ spans });
            }
        }
        else if (block.kind === "tool") {
            lines.push({ spans: [] });
            const name = block.toolName ?? "tool";
            const summary = block.toolSummary ? ` ${block.toolSummary}` : "";
            lines.push({
                spans: [
                    { text: "  ", style: undefined },
                    { text: "⚙ ", style: this.s.tool },
                    { text: name, style: this.s.tool },
                    { text: summary, style: this.s.dim }
                ]
            });
            const clickable = block.toolContent !== undefined ? block.id : undefined;
            const callLine = {
                spans: [
                    { text: "  ", style: undefined },
                    { text: "⚙ ", style: this.s.tool },
                    { text: name, style: this.s.tool },
                    { text: summary, style: this.s.dim }
                ],
                clickableBlock: clickable
            };
            lines[lines.length - 1] = callLine;
            if (block.toolPending) {
                lines.push({
                    spans: [{ text: `  … ${block.toolPendingLabel ?? "working"}`, style: this.s.dim }],
                    clickableBlock: clickable
                });
            }
            else if (block.toolResultSummary !== undefined || block.toolOk !== undefined) {
                const ok = block.toolOk === true;
                const resultSummary = block.toolResultSummary ?? "";
                lines.push({
                    spans: [
                        { text: "  ", style: undefined },
                        { text: ok ? "✓ " : "✗ ", style: ok ? this.s.toolOk : this.s.toolErr },
                        { text: resultSummary, style: ok ? this.s.dim : this.s.toolErr }
                    ],
                    clickableBlock: clickable
                });
            }
            if (!block.toolPending && block.toolPreview && block.toolPreview.diff) {
                const preview = block.toolPreview;
                lines.push({
                    spans: [
                        { text: "  ", style: undefined },
                        { text: "± ", style: this.s.cyan },
                        { text: preview.path, style: this.s.white },
                        { text: `  +${preview.additions}`, style: this.s.diffAdd },
                        { text: ` -${preview.deletions}`, style: this.s.diffDel }
                    ],
                    clickableBlock: clickable
                });
                const diffLines = preview.diff.split("\n");
                const limit = block.expanded ? 220 : 12;
                const shown = diffLines.slice(0, limit);
                for (const raw of shown) {
                    let style = this.s.dim;
                    if (raw.startsWith("+++") || raw.startsWith("---")) {
                        style = this.s.codeBorder;
                    }
                    else if (raw.startsWith("@@")) {
                        style = this.s.diffHunk;
                    }
                    else if (raw.startsWith("+")) {
                        style = this.s.diffAdd;
                    }
                    else if (raw.startsWith("-")) {
                        style = this.s.diffDel;
                    }
                    const wrapped = this.wrapWith([{ text: raw.length > 0 ? raw : " ", style }], contentWidth, [{ text: "    ", style: undefined }], [{ text: "    ", style: undefined }]);
                    for (const lineSpans of wrapped) {
                        lines.push({ spans: lineSpans, clickableBlock: clickable });
                    }
                }
                if (diffLines.length > limit) {
                    lines.push({
                        spans: [
                            {
                                text: `    … ${diffLines.length - limit} more diff lines · click to ${block.expanded ? "collapse" : "expand"}`,
                                style: this.s.dim
                            }
                        ],
                        clickableBlock: clickable
                    });
                }
            }
            if (block.expanded && block.toolContent !== undefined) {
                const rawLines = block.toolContent.replace(/\r\n/g, "\n").split("\n");
                const limit = 80;
                const shown = rawLines.slice(0, limit);
                for (const raw of shown) {
                    const wrapped = this.wrapWith([{ text: raw.length > 0 ? raw : " ", style: this.s.code }], contentWidth, [{ text: "    ", style: undefined }], [{ text: "    ", style: undefined }]);
                    for (const lineSpans of wrapped) {
                        lines.push({ spans: lineSpans, clickableBlock: clickable });
                    }
                }
                if (rawLines.length > limit) {
                    lines.push({
                        spans: [{ text: `    … ${rawLines.length - limit} more lines`, style: this.s.dim }],
                        clickableBlock: clickable
                    });
                }
            }
        }
        else if (block.kind === "system") {
            lines.push({ spans: [] });
            const tone = block.tone ?? "info";
            const icon = tone === "success" ? "✓" : tone === "warning" ? "!" : tone === "error" ? "✗" : "›";
            const iconStyle = tone === "success"
                ? this.s.green
                : tone === "warning"
                    ? this.s.yellow
                    : tone === "error"
                        ? this.s.red
                        : this.s.cyan;
            const textStyle = tone === "warning" ? this.s.yellow : tone === "error" ? this.s.red : this.s.white;
            const wrapped = this.wrapWith([{ text: block.text ?? "", style: textStyle }], contentWidth, [
                { text: "  ", style: undefined },
                { text: `${icon} `, style: iconStyle }
            ], [{ text: "  ", style: undefined }]);
            for (const lineSpans of wrapped) {
                lines.push({ spans: lineSpans });
            }
        }
        block.cache = { width, version: block.version, lines };
        return lines;
    }
    render() {
        if (this.closed) {
            return;
        }
        this.hitRegions = [];
        const w = Math.max(10, this.width);
        const h = Math.max(6, this.height);
        this.grid = Array.from({ length: h }, () => Array.from({ length: w }, () => ({ ch: " " })));
        const layout = this.layout();
        this.renderHeader(layout);
        this.renderWorkspaceLine(layout);
        this.renderTranscript(layout);
        this.renderInput(layout);
        this.renderStatus(layout);
        const matches = this.paletteMatches();
        if (matches.length > 0) {
            this.renderPalette(layout, matches);
        }
        if (this.modal) {
            this.renderModal();
        }
        this.flush();
    }
    flush() {
        const rows = [];
        for (let y = 0; y < this.grid.length; y += 1) {
            const gridRow = this.grid[y];
            let output = "";
            let currentPrefix = "";
            for (let x = 0; x < gridRow.length; x += 1) {
                const cell = gridRow[x];
                if (cell.cont) {
                    continue;
                }
                const prefix = this.stylePrefix(cell.style);
                if (prefix !== currentPrefix) {
                    output += "\x1b[0m";
                    if (prefix !== "") {
                        output += prefix;
                    }
                    currentPrefix = prefix;
                }
                output += cell.ch.length > 0 ? cell.ch : " ";
            }
            if (currentPrefix !== "") {
                output += "\x1b[0m";
            }
            output += "\x1b[K";
            rows.push(output);
        }
        process.stdout.write(`\x1b[H${rows.join("\r\n")}`);
    }
    addHit(x1, x2, y, action) {
        if (x2 < x1) {
            return;
        }
        this.hitRegions.push({ x1, x2, y, action });
    }
    findHit(col, row) {
        for (let index = this.hitRegions.length - 1; index >= 0; index -= 1) {
            const hit = this.hitRegions[index];
            if (hit.y === row && col >= hit.x1 && col <= hit.x2) {
                return hit;
            }
        }
        return undefined;
    }
    renderHeader(layout) {
        const y = 0;
        let x = 1;
        const brandName = APP_NAME;
        const brandSpans = [...this.gradientSpans(brandName)];
        const brandW = this.spansWidth(brandSpans);
        const brandStart = x;
        if (x + brandW <= this.width) {
            this.drawSpans(y, x, brandSpans, this.width - x);
            x += brandW;
            this.addHit(brandStart, brandStart + brandW - 1, y, () => this.openAboutModal());
            x += 1;
        }
        const pills = [
            { label: `${this.runtime.label} ▾`, style: this.s.pill, action: () => this.openProviderModal() },
            { label: `${this.runtime.model} ▾`, style: this.s.pill, action: () => this.openModelModal() },
            {
                label: `auto:${this.sessionAlwaysAllow ? "session" : this.autoApprove ? "on" : "off"}`,
                style: this.commandAutoApproved() ? this.s.pillActive : this.s.pillWarn,
                action: () => {
                    if (!this.guardIdle()) {
                        return;
                    }
                    this.toggleAuto();
                }
            },
            {
                label: `think:${this.runtime.thinking ? "on" : "off"}`,
                style: this.runtime.thinking ? this.s.pillActive : this.s.pill,
                action: () => {
                    if (!this.guardIdle()) {
                        return;
                    }
                    this.toggleThink();
                }
            },
            { label: "settings", style: this.s.pill, action: () => this.openSettingsModal() },
            { label: "help", style: this.s.pill, action: () => this.openHelpModal() },
            {
                label: "new chat",
                style: this.s.pill,
                action: () => {
                    if (!this.guardIdle()) {
                        return;
                    }
                    this.startNewConversation();
                }
            }
        ];
        for (const pill of pills) {
            const label = pill.label;
            const text = ` ${label} `;
            const w = this.textWidth(text);
            if (x + w > this.width) {
                continue;
            }
            this.drawText(y, x, text, pill.style, w);
            const action = pill.action;
            this.addHit(x, x + w - 1, y, action);
            x += w + 1;
        }
    }
    renderWorkspaceLine(layout) {
        const y = 1;
        for (let x = 0; x < this.width; x += 1) {
            this.putChar(y, x, "─", this.s.headerLine);
        }
        const workspaceBudget = Math.max(10, this.width - 28);
        const workspaceText = this.truncateText(this.workspace, workspaceBudget);
        const spans = [
            { text: " workspace ", style: this.s.workspaceTag },
            { text: ` ${workspaceText} `, style: this.s.workspaceTag }
        ];
        const used = this.drawSpans(y, 2, spans, this.width - 2, this.s.workspaceTag);
        const title = this.conversationTitle || "New Chat";
        const x = 2 + used + 1;
        const remaining = this.width - x - 2;
        if (remaining >= 12) {
            const titleText = this.truncateText(title, Math.max(4, remaining - 8));
            const titleSpans = [
                { text: " chat ", style: this.s.chatTag },
                { text: ` ${titleText} `, style: this.s.chatTag }
            ];
            const width = this.drawSpans(y, x, titleSpans, this.width - x - 1);
            if (width > 0) {
                this.addHit(x, x + width - 1, y, () => this.openChatsModal());
            }
        }
    }
    renderTranscript(layout) {
        const flat = [];
        for (const block of this.transcript) {
            const lines = this.getBlockLines(block, layout.contentWidth);
            for (const line of lines) {
                flat.push(line);
            }
        }
        this.totalLines = flat.length;
        const maxScroll = Math.max(0, flat.length - layout.transcriptRows);
        if (this.followBottom) {
            this.scrollTop = maxScroll;
        }
        this.scrollTop = clamp(this.scrollTop, 0, maxScroll);
        for (let index = 0; index < layout.transcriptRows; index += 1) {
            const lineIndex = this.scrollTop + index;
            const y = 2 + index;
            if (lineIndex >= flat.length) {
                break;
            }
            const line = flat[lineIndex];
            this.drawSpans(y, 1, line.spans, layout.contentWidth);
            if (line.clickableBlock !== undefined) {
                const blockId = line.clickableBlock;
                this.addHit(1, 1 + layout.contentWidth - 1, y, () => this.toggleBlock(blockId));
            }
        }
        if (flat.length > layout.transcriptRows && layout.transcriptRows > 0) {
            const x = layout.scrollbarCol;
            const trackTop = 2;
            const rows = layout.transcriptRows;
            const thumbSize = Math.max(1, Math.min(rows, Math.floor((rows * rows) / flat.length)));
            const thumbTop = maxScroll > 0 ? Math.floor((this.scrollTop / maxScroll) * Math.max(0, rows - thumbSize)) : 0;
            for (let index = 0; index < rows; index += 1) {
                const y = trackTop + index;
                if (index >= thumbTop && index < thumbTop + thumbSize) {
                    this.putChar(y, x, "█", this.s.scrollThumb);
                }
                else {
                    this.putChar(y, x, "│", this.s.scrollTrack);
                }
            }
        }
        if (!this.followBottom && flat.length > layout.transcriptRows) {
            const y = 2 + layout.transcriptRows - 1;
            this.drawText(y, Math.max(1, this.width - 12), " ↓ more below", this.s.yellow, 12);
        }
    }
    renderInput(layout) {
        const w = this.width;
        const top = layout.inputTop;
        if (top + 2 >= this.height) {
            return;
        }
        const title = [{ text: " Message ", style: this.s.borderTitle }];
        this.drawBox(top, 0, w, 3, this.s.border, title);
        const row = top + 1;
        const promptX = 2;
        const textX = 4;
        const textWidth = Math.max(4, w - textX - 2);
        this.drawText(row, promptX, "❯", this.modal ? this.s.dim : this.s.inputPrompt);
        const chars = this.inputChars;
        if (this.modal) {
            const visible = this.truncateText(this.inputText, textWidth);
            this.drawText(row, textX, visible, this.s.dim, textWidth);
            return;
        }
        if (chars.length === 0) {
            this.putChar(row, textX, " ", this.s.cursor);
            const placeholder = this.busy
                ? "Agent is working… press Esc to cancel"
                : "Ask anything, or type / for commands…";
            this.drawText(row, textX + 1, this.truncateText(placeholder, Math.max(0, textWidth - 1)), this.s.placeholder, textWidth - 1);
            return;
        }
        const cursorCharWidth = this.cursor < chars.length ? charWidth(chars[this.cursor]) : 1;
        const widthRange = (from, to) => {
            let sum = 0;
            for (let index = from; index < to && index < chars.length; index += 1) {
                sum += charWidth(chars[index]);
            }
            return sum;
        };
        let start = 0;
        while (start < this.cursor && widthRange(start, this.cursor) + cursorCharWidth > textWidth) {
            start += 1;
        }
        let x = textX;
        const limit = textX + textWidth;
        for (let index = start; index < chars.length; index += 1) {
            const ch = chars[index];
            const cw = charWidth(ch);
            if (cw === 0) {
                this.putChar(row, x, ch, this.s.inputText);
                continue;
            }
            if (x + cw > limit) {
                break;
            }
            if (index === this.cursor) {
                this.putChar(row, x, ch, this.s.cursor);
            }
            else {
                this.putChar(row, x, ch, this.s.inputText);
            }
            x += cw;
            if (index === this.cursor) {
                x += 0;
            }
        }
        if (this.cursor === chars.length && x < limit) {
            this.putChar(row, x, " ", this.s.cursor);
        }
    }
    renderStatus(layout) {
        const y = layout.statusRow;
        const leftSpans = [];
        if (this.spinnerActive) {
            const frame = SPINNER_FRAMES[this.spinnerFrame % SPINNER_FRAMES.length];
            const elapsed = ((Date.now() - this.spinnerStarted) / 1000).toFixed(1);
            leftSpans.push({ text: "  " });
            leftSpans.push({ text: frame, style: this.s.cyan });
            leftSpans.push({ text: ` ${this.spinnerLabel}`, style: this.s.dim });
            leftSpans.push({ text: ` ${elapsed}s`, style: this.s.gray });
        }
        else if (!this.runtime.apiKey) {
            leftSpans.push({ text: "  " });
            leftSpans.push({ text: "! ", style: this.s.yellow });
            leftSpans.push({
                text: `No API key for ${this.runtime.label} · /key ${this.currentProvider} <api_key>`,
                style: this.s.yellow
            });
        }
        else {
            leftSpans.push({ text: "  " });
            leftSpans.push({ text: "● ", style: this.s.green });
            leftSpans.push({ text: "Ready", style: this.s.dim });
        }
        this.drawSpans(y, 0, leftSpans, this.width);
        const leftWidth = this.spansWidth(leftSpans);
        let hint;
        if (this.modal) {
            hint = this.modal.type === "confirm" ? "←/→ select · Enter confirm · y/n · Esc" : "↑↓ move · Enter select · Esc close";
        }
        else if (this.busy) {
            hint = "Esc cancel · wheel/drag scroll";
        }
        else {
            hint = "Enter send · Tab complete · wheel/drag scroll · Ctrl+C exit";
        }
        let hintText = this.truncateText(hint, Math.max(0, this.width - 4));
        let hintWidth = this.textWidth(hintText);
        if (leftWidth + hintWidth + 2 > this.width) {
            hintText = this.truncateText("Ctrl+C exit", Math.max(0, this.width - leftWidth - 3));
            hintWidth = this.textWidth(hintText);
        }
        if (hintWidth > 0 && leftWidth + hintWidth + 2 <= this.width) {
            this.drawText(y, this.width - hintWidth - 1, hintText, this.s.dim, hintWidth);
        }
    }
    paletteMatches() {
        if (this.modal || this.busy) {
            return [];
        }
        const text = this.inputText;
        if (!text.startsWith("/") || text.includes(" ")) {
            return [];
        }
        const query = text.toLowerCase();
        if (query === "/") {
            return COMMANDS;
        }
        return COMMANDS.filter((command) => command.name.startsWith(query));
    }
    renderPalette(layout, matches) {
        const maxRows = Math.max(1, Math.min(7, layout.inputTop - 2));
        const visible = Math.min(maxRows, matches.length);
        this.paletteIndex = clamp(this.paletteIndex, 0, matches.length - 1);
        let startIndex = 0;
        if (this.paletteIndex >= visible) {
            startIndex = this.paletteIndex - visible + 1;
        }
        const boxH = visible + 2;
        const boxW = Math.min(Math.max(24, this.width - 2), 68);
        const col = Math.max(0, Math.min(1, this.width - boxW));
        const top = layout.inputTop - boxH;
        if (top < 2) {
            return;
        }
        this.fillRect(top, col, boxW, boxH, this.s.paletteBg);
        const title = [{ text: " Commands ", style: this.s.paletteTitle }];
        this.drawBox(top, col, boxW, boxH, this.s.paletteBorder, title);
        const contentX = col + 2;
        const contentW = boxW - 4;
        for (let rowIndex = 0; rowIndex < visible; rowIndex += 1) {
            const itemIndex = startIndex + rowIndex;
            const item = matches[itemIndex];
            if (!item) {
                continue;
            }
            const y = top + 1 + rowIndex;
            const selected = itemIndex === this.paletteIndex;
            if (selected) {
                this.fillRect(y, contentX, contentW, 1, this.s.paletteSelected);
            }
            const base = selected ? this.s.paletteSelected : this.s.paletteBg;
            const nameText = this.truncateText(item.name, Math.max(6, contentW));
            const nameW = this.textWidth(nameText);
            this.drawSpans(y, contentX, [{ text: nameText, style: selected ? this.s.paletteSelected : this.s.accent }], contentW, base);
            const descStart = contentX + nameW + 2;
            const descMax = contentX + contentW - descStart;
            if (descMax > 2) {
                this.drawSpans(y, descStart, [{ text: this.truncateText(item.description, descMax), style: selected ? this.s.paletteSelected : this.s.dim }], descMax, base);
            }
            const commandName = item.name;
            this.addHit(col, col + boxW - 1, y, () => {
                this.clearInput();
                void this.handleSlash(commandName);
            });
        }
    }
    modalGeometry(modal) {
        const boxW = this.width >= 24 ? Math.min(76, this.width - 4) : Math.max(12, this.width - 2);
        const contentW = Math.max(8, boxW - 4);
        const maxContentRows = Math.max(1, Math.min(18, this.height - 8));
        let contentRows = 1;
        let textLines = [];
        if (modal.type === "text") {
            textLines = [];
            for (const raw of modal.lines ?? []) {
                const wrapped = this.wrapSpans([{ text: raw.length > 0 ? raw : " ", style: this.s.modalText }], contentW);
                for (const lineSpans of wrapped) {
                    textLines.push(lineSpans);
                }
            }
            if (textLines.length === 0) {
                textLines.push([]);
            }
            contentRows = Math.min(maxContentRows, Math.max(1, textLines.length));
        }
        else if (modal.type === "confirm") {
            textLines = [];
            for (const raw of (modal.question ?? "").replace(/\r\n/g, "\n").split("\n")) {
                const wrapped = this.wrapSpans([{ text: raw, style: this.s.modalText }], contentW);
                for (const lineSpans of wrapped) {
                    textLines.push(lineSpans);
                }
            }
            contentRows = Math.min(maxContentRows, Math.max(1, textLines.length));
        }
        else {
            const count = modal.options?.length ?? 0;
            contentRows = Math.min(maxContentRows, Math.max(1, count));
        }
        let boxH = contentRows + 3;
        if (boxH > this.height) {
            boxH = Math.max(5, this.height);
            contentRows = Math.max(1, boxH - 3);
        }
        const row = Math.max(0, Math.floor((this.height - boxH) / 2));
        const col = Math.max(0, Math.floor((this.width - boxW) / 2));
        return {
            boxW,
            boxH,
            contentW,
            contentRows,
            maxContentRows,
            row,
            col,
            contentX: col + 2,
            contentTop: row + 1,
            footerY: row + boxH - 2,
            textLines
        };
    }
    renderModal() {
        const modal = this.modal;
        if (!modal) {
            return;
        }
        const geo = this.modalGeometry(modal);
        this.fillRect(geo.row, geo.col, geo.boxW, geo.boxH, this.s.modalBg);
        const title = [{ text: ` ${modal.title} `, style: this.s.modalTitle }];
        this.drawBox(geo.row, geo.col, geo.boxW, geo.boxH, this.s.modalBorder, title);
        if (modal.type === "text" || modal.type === "confirm") {
            const lines = geo.textLines;
            const maxScroll = Math.max(0, lines.length - geo.contentRows);
            modal.scroll = clamp(modal.scroll ?? 0, 0, maxScroll);
            const start = modal.type === "text" ? modal.scroll : 0;
            for (let index = 0; index < geo.contentRows; index += 1) {
                const lineSpans = lines[start + index];
                if (!lineSpans) {
                    continue;
                }
                this.drawSpans(geo.contentTop + index, geo.contentX, lineSpans, geo.contentW, this.s.modalBg);
            }
            if (modal.type === "text" && maxScroll > 0) {
                const indicator = modal.scroll <= 0 ? "▲" : modal.scroll >= maxScroll ? "▼" : "↕";
                this.drawText(geo.footerY - 0, geo.col + geo.boxW - 2, indicator, this.s.modalDim, 1);
            }
        }
        else {
            const options = modal.options ?? [];
            if (options.length > 0) {
                modal.selected = clamp(modal.selected ?? 0, 0, options.length - 1);
                let scroll = modal.scroll ?? 0;
                if (modal.selected < scroll) {
                    scroll = modal.selected;
                }
                if (modal.selected >= scroll + geo.contentRows) {
                    scroll = modal.selected - geo.contentRows + 1;
                }
                scroll = clamp(scroll, 0, Math.max(0, options.length - geo.contentRows));
                modal.scroll = scroll;
                for (let index = 0; index < geo.contentRows; index += 1) {
                    const optionIndex = scroll + index;
                    const option = options[optionIndex];
                    if (!option) {
                        continue;
                    }
                    const y = geo.contentTop + index;
                    const selected = optionIndex === modal.selected;
                    const base = selected ? this.s.selectedRow : this.s.modalBg;
                    if (selected) {
                        this.fillRect(y, geo.contentX, geo.contentW, 1, this.s.selectedRow);
                    }
                    const marker = selected ? "● " : "○ ";
                    let x = geo.contentX;
                    x += this.drawSpans(y, x, [{ text: marker, style: selected ? this.s.selectedRow : this.s.dim }], geo.contentW, base);
                    const labelMax = Math.max(6, geo.contentW - 2);
                    const labelText = this.truncateText(option.label, labelMax);
                    const labelW = this.textWidth(labelText);
                    x += this.drawSpans(y, x, [{ text: labelText, style: selected ? this.s.selectedRow : this.s.strong }], geo.contentX + geo.contentW - x, base);
                    if (option.detail) {
                        const detailStart = x + 2;
                        const detailMax = geo.contentX + geo.contentW - detailStart;
                        if (detailMax > 3) {
                            this.drawSpans(y, detailStart, [{ text: this.truncateText(option.detail, detailMax), style: selected ? this.s.selectedRow : this.s.modalDim }], detailMax, base);
                        }
                    }
                    const action = option.action;
                    this.addHit(geo.col, geo.col + geo.boxW - 1, y, () => {
                        this.modal = null;
                        void Promise.resolve(action()).catch((error) => {
                            this.addSystem(error instanceof Error ? error.message : String(error), "error");
                        });
                    });
                }
            }
        }
        const footer = geo.footerY;
        if (modal.type === "confirm") {
            const selected = modal.selectedButton ?? 0;
            const buttons = [
                { label: "[ No ]", style: selected === 0 ? this.s.buttonDanger : this.s.button, value: "no" },
                { label: "[ Yes ]", style: selected === 1 ? this.s.buttonPrimary : this.s.button, value: "yes" },
                { label: "[ Always Allow ]", style: selected === 2 ? this.s.buttonAlways : this.s.button, value: "always" }
            ];
            const totalW = buttons.reduce((sum, button) => sum + button.label.length, 0) + 2 * (buttons.length - 1);
            let bx = geo.col + geo.boxW - 2 - totalW;
            if (bx < geo.contentX) {
                bx = geo.contentX;
            }
            const hintMax = bx - geo.contentX - 2;
            if (hintMax > 8) {
                this.drawText(footer, geo.contentX, this.truncateText("←/→ select · Enter · y/n/a", hintMax), this.s.modalDim, hintMax);
            }
            for (const button of buttons) {
                this.drawSpans(footer, bx, [{ text: button.label, style: button.style }], this.width - bx, this.s.modalBg);
                const value = button.value;
                this.addHit(bx, bx + button.label.length - 1, footer, () => this.resolveConfirm(value));
                bx += button.label.length + 2;
            }
            return;
        }
        const closeLabel = "[ Close ]";
        const closeW = closeLabel.length;
        let closeX = geo.col + geo.boxW - 2 - closeW;
        if (closeX < geo.contentX) {
            closeX = geo.contentX;
        }
        this.drawSpans(footer, closeX, [{ text: closeLabel, style: this.s.button }], this.width - closeX, this.s.modalBg);
        this.addHit(closeX, closeX + closeW - 1, footer, () => this.closeModal());
        const hint = modal.type === "options"
            ? "↑↓ move · Enter select · Esc close"
            : "Esc close · wheel scroll";
        const hintMax = closeX - geo.contentX - 2;
        if (hintMax > 4) {
            this.drawText(footer, geo.contentX, this.truncateText(hint, hintMax), this.s.modalDim, hintMax);
        }
    }
    get inputText() {
        return this.inputChars.join("");
    }
    guardIdle() {
        if (this.busy) {
            this.addSystem("Agent is working. Press Esc to cancel before changing settings.", "warning");
            return false;
        }
        return true;
    }
    addBlock(partial) {
        const block = this.makeBlock(partial);
        this.transcript.push(block);
        this.render();
        return block;
    }
    addSystem(message, tone = "info") {
        if (this.closed) {
            return;
        }
        this.transcript.push(this.makeBlock({ kind: "system", text: message, tone }));
        this.render();
    }
    scheduleRender() {
        if (this.closed || this.renderTimer) {
            return;
        }
        this.renderTimer = setTimeout(() => {
            this.renderTimer = null;
            if (!this.closed) {
                this.render();
            }
        }, 16);
    }
    findStreamBlock(id, kind) {
        if (id === null) {
            return undefined;
        }
        const block = this.transcript.find((entry) => entry.id === id);
        return block && block.kind === kind ? block : undefined;
    }
    beginReasoning() {
        this.stopSpinner();
        this.thinkingBlockId = null;
    }
    appendReasoning(text) {
        let block = this.findStreamBlock(this.thinkingBlockId, "thinking");
        if (!block) {
            block = this.makeBlock({ kind: "thinking", text: "", expanded: false });
            this.transcript.push(block);
            this.thinkingBlockId = block.id;
        }
        block.text = (block.text ?? "") + text;
        block.version += 1;
        this.scheduleRender();
    }
    endReasoning(text) {
        let block = this.findStreamBlock(this.thinkingBlockId, "thinking");
        if (block) {
            if (!text.trim()) {
                const id = block.id;
                this.transcript = this.transcript.filter((entry) => entry.id !== id);
                block = undefined;
            }
            else {
                block.text = text;
                block.version += 1;
            }
        }
        else if (text.trim()) {
            this.transcript.push(this.makeBlock({ kind: "thinking", text, expanded: false }));
        }
        this.thinkingBlockId = null;
        this.render();
    }
    beginResponse(label) {
        this.stopSpinner();
        this.responseBlockId = null;
        this.streamLabel = label;
    }
    appendResponse(text) {
        let block = this.findStreamBlock(this.responseBlockId, "assistant");
        if (!block) {
            const label = this.streamLabel || `${this.runtime.label} · ${this.runtime.model}`;
            block = this.makeBlock({ kind: "assistant", text: "", label });
            this.transcript.push(block);
            this.responseBlockId = block.id;
        }
        block.text = (block.text ?? "") + text;
        block.version += 1;
        this.scheduleRender();
    }
    endResponse(text, label) {
        let block = this.findStreamBlock(this.responseBlockId, "assistant");
        if (block) {
            if (!text.trim()) {
                const id = block.id;
                this.transcript = this.transcript.filter((entry) => entry.id !== id);
                block = undefined;
            }
            else {
                block.text = text;
                block.label = label;
                block.version += 1;
            }
        }
        else if (text.trim()) {
            this.transcript.push(this.makeBlock({ kind: "assistant", text, label }));
        }
        this.responseBlockId = null;
        this.render();
    }
    printUser(text) {
        this.followBottom = true;
        this.transcript.push(this.makeBlock({ kind: "user", text }));
        this.render();
    }
    printThinking(text) {
        this.stopSpinner();
        this.transcript.push(this.makeBlock({ kind: "thinking", text, expanded: false }));
        this.render();
    }
    printAssistant(text, label) {
        this.stopSpinner();
        this.transcript.push(this.makeBlock({ kind: "assistant", text, label }));
        this.render();
    }
    printToolCall(name, summary, progress) {
        this.stopSpinner();
        this.transcript.push(this.makeBlock({
            kind: "tool",
            toolName: name,
            toolSummary: summary,
            toolPending: true,
            toolPendingLabel: progress
        }));
        this.render();
    }
    printToolResult(result) {
        this.stopSpinner();
        for (let index = this.transcript.length - 1; index >= 0; index -= 1) {
            const block = this.transcript[index];
            if (block.kind === "tool" && block.toolPending) {
                block.toolPending = false;
                block.toolOk = result.ok;
                block.toolResultSummary = result.summary ?? (result.content.split("\n")[0] ?? "").slice(0, 120);
                block.toolContent = result.content;
                block.toolPreview = result.preview;
                block.version += 1;
                this.render();
                return;
            }
        }
        this.addBlock({
            kind: "tool",
            toolName: "tool",
            toolResultSummary: result.summary ?? "",
            toolOk: result.ok,
            toolContent: result.content,
            toolPreview: result.preview
        });
    }
    startSpinner(label) {
        this.spinnerActive = true;
        this.spinnerLabel = label;
        this.spinnerStarted = Date.now();
        this.spinnerFrame = 0;
        this.render();
    }
    stopSpinner() {
        if (!this.spinnerActive) {
            return;
        }
        this.spinnerActive = false;
        this.render();
    }
    printWarning(message) {
        this.addSystem(message, "warning");
    }
    line(_text) {
        return;
    }
    confirm(description) {
        this.stopSpinner();
        return new Promise((resolve) => {
            this.modal = {
                type: "confirm",
                title: "Confirm Command",
                question: description,
                selectedButton: 0,
                resolve
            };
            this.render();
        });
    }
    resolveConfirm(value) {
        const modal = this.modal;
        if (!modal || modal.type !== "confirm") {
            return;
        }
        this.modal = null;
        if (value === "always") {
            this.sessionAlwaysAllow = true;
            this.syncAutoApprove();
        }
        this.render();
        if (value === "always") {
            this.addSystem("Always Allow enabled for this conversation. Shell commands will run without confirmation.", "success");
        }
        const resolve = modal.resolve;
        if (resolve) {
            resolve(value);
        }
    }
    closeModal() {
        const modal = this.modal;
        if (!modal) {
            return;
        }
        if (modal.type === "confirm") {
            this.resolveConfirm("no");
            return;
        }
        this.modal = null;
        this.render();
    }
    modalScrollBy(delta) {
        const modal = this.modal;
        if (!modal) {
            return;
        }
        if (modal.type === "text") {
            const geo = this.modalGeometry(modal);
            const maxScroll = Math.max(0, geo.textLines.length - geo.contentRows);
            modal.scroll = clamp((modal.scroll ?? 0) + delta, 0, maxScroll);
            this.render();
        }
        else if (modal.type === "options") {
            const options = modal.options ?? [];
            if (options.length === 0) {
                return;
            }
            const step = delta > 0 ? 1 : -1;
            modal.selected = clamp((modal.selected ?? 0) + step, 0, options.length - 1);
            this.render();
        }
    }
    activateSelectedOption() {
        const modal = this.modal;
        if (!modal || modal.type !== "options") {
            return;
        }
        const options = modal.options ?? [];
        const selected = clamp(modal.selected ?? 0, 0, options.length - 1);
        const option = options[selected];
        if (!option) {
            return;
        }
        this.modal = null;
        void Promise.resolve(option.action()).catch((error) => {
            this.addSystem(error instanceof Error ? error.message : String(error), "error");
        });
    }
    handleModalKey(key) {
        const modal = this.modal;
        if (!modal) {
            return;
        }
        if (key.type === "escape" || (key.type === "ctrl-c" && modal.type !== "confirm")) {
            this.closeModal();
            return;
        }
        if (modal.type === "confirm") {
            if (key.type === "ctrl-c") {
                this.resolveConfirm("no");
                return;
            }
            if (key.type === "char") {
                const ch = key.char.toLowerCase();
                if (ch === "y") {
                    this.resolveConfirm("yes");
                    return;
                }
                if (ch === "n") {
                    this.resolveConfirm("no");
                    return;
                }
                if (ch === "a") {
                    this.resolveConfirm("always");
                    return;
                }
            }
            if (key.type === "left" || key.type === "right" || key.type === "tab") {
                const direction = key.type === "left" ? -1 : 1;
                const current = modal.selectedButton ?? 0;
                modal.selectedButton = (current + direction + 3) % 3;
                this.render();
                return;
            }
            if (key.type === "enter") {
                const selected = modal.selectedButton ?? 0;
                this.resolveConfirm(selected === 0 ? "no" : selected === 1 ? "yes" : "always");
                return;
            }
            return;
        }
        if (modal.type === "text") {
            const geo = this.modalGeometry(modal);
            const maxScroll = Math.max(0, geo.textLines.length - geo.contentRows);
            const page = Math.max(1, geo.contentRows - 2);
            if (key.type === "up") {
                modal.scroll = clamp((modal.scroll ?? 0) - 1, 0, maxScroll);
            }
            else if (key.type === "down") {
                modal.scroll = clamp((modal.scroll ?? 0) + 1, 0, maxScroll);
            }
            else if (key.type === "pageup") {
                modal.scroll = clamp((modal.scroll ?? 0) - page, 0, maxScroll);
            }
            else if (key.type === "pagedown") {
                modal.scroll = clamp((modal.scroll ?? 0) + page, 0, maxScroll);
            }
            else if (key.type === "home") {
                modal.scroll = 0;
            }
            else if (key.type === "end") {
                modal.scroll = maxScroll;
            }
            else if (key.type === "enter") {
                this.closeModal();
                return;
            }
            this.render();
            return;
        }
        const options = modal.options ?? [];
        if (options.length === 0) {
            return;
        }
        const current = clamp(modal.selected ?? 0, 0, options.length - 1);
        if (key.type === "up") {
            modal.selected = current <= 0 ? options.length - 1 : current - 1;
            this.render();
        }
        else if (key.type === "down" || key.type === "tab") {
            modal.selected = current >= options.length - 1 ? 0 : current + 1;
            this.render();
        }
        else if (key.type === "home") {
            modal.selected = 0;
            this.render();
        }
        else if (key.type === "end") {
            modal.selected = options.length - 1;
            this.render();
        }
        else if (key.type === "enter") {
            this.activateSelectedOption();
        }
    }
    openProviderModal() {
        const options = PROVIDER_ORDER.map((id) => {
            const meta = PROVIDERS[id];
            const key = resolveApiKey(this.config, id);
            const source = key ? (this.config.apiKeys[id] ? "saved" : "env") : "missing";
            return {
                id,
                label: meta.label,
                detail: `${id} · ${meta.defaultModel} · key ${source}`,
                action: () => this.switchProvider(id)
            };
        });
        this.modal = {
            type: "options",
            title: "Select Provider",
            options,
            selected: Math.max(0, PROVIDER_ORDER.indexOf(this.currentProvider)),
            scroll: 0
        };
        this.render();
    }
    openModelModal() {
        const meta = PROVIDERS[this.currentProvider];
        const options = meta.models.map((model) => ({
            id: model,
            label: model,
            detail: model === this.runtime.model ? "current" : "",
            action: () => this.setModel(model)
        }));
        this.modal = {
            type: "options",
            title: `${meta.label} Models`,
            options,
            selected: Math.max(0, meta.models.indexOf(this.runtime.model)),
            scroll: 0
        };
        this.render();
    }
    openTextModal(title, lines) {
        this.modal = { type: "text", title, lines, scroll: 0 };
        this.render();
    }
    openHelpModal() {
        const lines = [
            "CHAT",
            "  Type a request and press Enter. ZynoxCode can inspect files, edit code, run commands,",
            "  debug issues, run tests, write documentation, and operate on the workspace.",
            "",
            "CONVERSATIONS",
            "  Chats are saved automatically under the user config directory.",
            "  The first message triggers AI title generation for the conversation.",
            "  Click the header new chat pill or use /new to start a fresh conversation.",
            "  Click the chat title in the workspace row or use /chats to open saved chats.",
            "  Saved conversations restore messages, thinking blocks, tool output, and file previews.",
            "",
            "KEYBOARD",
            "  Enter              Send message or run command",
            "  Tab                Complete selected slash command",
            "  Up / Down          Prompt history or navigate menus",
            "  Left / Right       Move input cursor",
            "  PageUp / PageDown  Scroll the conversation",
            "  Esc                Cancel request or close modal",
            "  Ctrl+C             Cancel request, clear input, or exit",
            "  Ctrl+A / Ctrl+E    Move to start or end of input",
            "  Ctrl+U / Ctrl+K    Delete before or after cursor",
            "  Ctrl+W             Delete previous word",
            "",
            "THINKING AND FILE PREVIEWS",
            "  Reasoning models display a collapsed Thinking block before the answer or tool step.",
            "  Click the Thinking block to expand the full reasoning in gray italic text.",
            "  File edits display a ± path preview with +additions and -deletions and diff lines.",
            "  Responses, tool calls, and file previews stream step by step as they happen.",
            "  Click a Thinking or tool entry to expand or collapse its details.",
            "  Use /think or the think header pill to toggle thinking on or off.",
            "",
            "SHELL COMMAND CONFIRMATION",
            "  Command prompts offer No, Yes, and Always Allow.",
            "  Always Allow permits shell commands for the current conversation only and is not saved.",
            "  It resets when a new conversation starts or a new session starts.",
            "",
            "MOUSE",
            "  Click header controls   Provider, model, auto-approve, thinking, settings, help, new chat",
            "  Click chat title        Open saved conversation history",
            "  Mouse wheel             Scroll conversation or modal text",
            "  Drag transcript         Slide the conversation up and down",
            "  Drag scrollbar          Jump and slide through the conversation",
            "  Click thinking entry    Expand or collapse gray reasoning text",
            "  Click tool entry        Expand or collapse tool output and file diff",
            "  Click modal rows        Select provider, model, skill, or setting",
            "  Click buttons           Close, confirm, cancel",
            "",
            "SKILLS",
            "  Skills are loaded from SKILL.md files in these locations:",
            ...formatSkillDirectories(this.workspace).map((directory) => `    ${directory}`),
            "  Use /skills to browse and inspect skills, or the Skills row in /settings.",
            "  The agent sees installed skills in its system prompt and loads them with load_skill.",
            "",
            "SETTINGS PAGE",
            "  Open /settings or click the settings header pill to manage provider, model, thinking,",
            "  auto-approve, session Always Allow, workspace, conversations, API keys, skills, tools,",
            "  and system info.",
            "",
            "COMMANDS",
            ...COMMANDS.map((command) => `  ${command.name.padEnd(12)} ${command.description}`),
            "",
            "SHORTCUTS",
            "  Type / to open the clickable command palette.",
            "  Use /key <provider> <api_key> to save an API key.",
            "  Use /provider and /model for pickers.",
            "  Use /chats for saved conversations and /new for a fresh chat.",
            "  Click the ZynoxCode brand in the header for about information."
        ];
        this.openTextModal("Help", lines);
    }
    openToolsModal() {
        const lines = ["Agent Tools"];
        lines.push("");
        for (const tool of TOOL_DEFS) {
            lines.push(`${tool.name}`);
            lines.push(`  ${tool.description}`);
            lines.push("");
        }
        this.openTextModal("Tools", lines);
    }
    openKeysModal() {
        const lines = ["API Keys", ""];
        for (const id of PROVIDER_ORDER) {
            const meta = PROVIDERS[id];
            const key = resolveApiKey(this.config, id);
            const source = key ? (this.config.apiKeys[id] ? "saved" : "env") : "missing";
            lines.push(`${meta.label.padEnd(15)} ${maskKey(key).padEnd(13)} ${source.padEnd(8)} env: ${meta.envKeys.join(", ")}`);
        }
        lines.push("");
        lines.push("Save a key:  /key <provider> <api_key>");
        lines.push("Examples:    /key openai sk-...");
        lines.push("             /key deepseek sk-...");
        lines.push("");
        lines.push("Provider key pages:");
        for (const id of PROVIDER_ORDER) {
            lines.push(`  ${PROVIDERS[id].label.padEnd(15)} ${PROVIDERS[id].keyUrl}`);
        }
        this.openTextModal("API Keys", lines);
    }
    openConfigModal() {
        const meta = PROVIDERS[this.currentProvider];
        const key = resolveApiKey(this.config, this.currentProvider);
        const source = key ? (this.config.apiKeys[this.currentProvider] ? "config" : "env") : "missing";
        this.openTextModal("Configuration", [
            `Provider   ${meta.label} (${this.currentProvider})`,
            `Model      ${this.runtime.model}`,
            `Base URL   ${this.runtime.baseUrl}`,
            `API key    ${maskKey(key)} (${source})`,
            `Workspace  ${this.workspace}`,
            `Approve    ${this.autoApprove ? "auto" : "confirm"}${this.sessionAlwaysAllow ? " · session Always Allow" : ""}`,
            `Thinking   ${this.runtime.thinking ? "enabled" : "disabled"}`,
            `Skills     ${this.skills.length} loaded`,
            `Chat       ${this.conversationTitle || "New Chat"} (${this.conversationId})`,
            `Config     ${CONFIG_FILE}`,
            `Platform   ${process.platform} ${process.arch}`,
            `Node       ${process.version}`
        ]);
    }
    openSystemModal() {
        const info = formatSystemInfo(gatherSystemInfo(this.workspace));
        this.openTextModal("System", info.split("\n"));
    }
    openAboutModal() {
        this.openTextModal("About", [
            `${APP_NAME} ${getAppVersion()}`,
            "Terminal AI Coding Agent",
            "",
            `Developer  ${DEVELOPER}`,
            `GitHub     ${GITHUB_URL}`,
            "License    MIT",
            "",
            "Providers  OpenAI · Anthropic · DeepSeek · Google Gemini · Grok (xAI)",
            "",
            "Controls",
            "  Click header controls, scroll with the mouse wheel, drag the transcript or scrollbar,",
            "  click tool entries to expand output, and click modal rows and buttons."
        ]);
    }
    invalidateAllBanners() {
        for (const block of this.transcript) {
            if (block.kind === "banner") {
                block.version += 1;
            }
        }
    }
    async switchProvider(target) {
        if (!this.guardIdle()) {
            return;
        }
        this.currentProvider = target;
        this.config.provider = target;
        await saveConfig(this.config);
        this.runtime = getRuntime(this.config, target);
        this.agent.updateRuntime(this.runtime);
        this.invalidateAllBanners();
        this.addSystem(`Switched to ${this.runtime.label} · ${this.runtime.model}`, "success");
        if (!this.runtime.apiKey) {
            this.addSystem(`No API key for ${this.runtime.label}. Set ${PROVIDERS[target].envKeys.join(" or ")} or run /key ${target} <api_key>.`, "warning");
        }
        this.persistConversation();
    }
    async setModel(model) {
        if (!this.guardIdle()) {
            return;
        }
        this.runtime = { ...this.runtime, model };
        this.config.models[this.currentProvider] = model;
        await saveConfig(this.config);
        this.agent.updateRuntime(this.runtime);
        this.invalidateAllBanners();
        this.addSystem(`Model set to ${model}`, "success");
        this.persistConversation();
    }
    async saveKey(target, key) {
        this.config.apiKeys[target] = key;
        await saveConfig(this.config);
        if (target === this.currentProvider) {
            this.runtime = { ...this.runtime, apiKey: key };
            this.agent.updateRuntime(this.runtime);
        }
        this.invalidateAllBanners();
        this.addSystem(`Saved API key for ${PROVIDERS[target].label} (${maskKey(key)})`, "success");
    }
    commandAutoApproved() {
        return this.autoApprove || this.sessionAlwaysAllow;
    }
    syncAutoApprove() {
        this.ctx.autoApprove = this.commandAutoApproved();
    }
    async toggleAuto() {
        const enable = !this.commandAutoApproved();
        this.autoApprove = enable;
        this.sessionAlwaysAllow = false;
        this.config.autoApprove = enable;
        this.syncAutoApprove();
        await saveConfig(this.config);
        this.addSystem(`Command auto-approve ${enable ? "enabled" : "disabled"}`, "success");
    }
    async toggleThink() {
        const next = !this.runtime.thinking;
        this.runtime = { ...this.runtime, thinking: next };
        this.config.thinking = next;
        await saveConfig(this.config);
        this.agent.updateRuntime(this.runtime);
        this.invalidateAllBanners();
        this.addSystem(`Thinking ${next ? "enabled" : "disabled"}`, "success");
    }
    changeWorkspace(target) {
        const resolved = path.resolve(this.workspace, target);
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
            this.addSystem(`Directory does not exist: ${resolved}`, "error");
            return;
        }
        this.workspace = resolved;
        this.agent.setWorkspace(resolved);
        this.ctx.root = resolved;
        this.reloadSkills();
        this.persistConversation();
        this.addSystem(`Workspace changed to ${resolved} · ${this.skills.length} skills loaded`, "success");
    }
    reloadSkills() {
        this.skills = discoverSkills(this.workspace);
        this.ctx.skills = this.skills;
        this.ctx.extraRoots = this.skills.map((skill) => skill.directory);
        this.agent.setSkills(this.skills);
        this.invalidateAllBanners();
    }
    showSkill(name) {
        const skill = findSkill(this.skills, name);
        if (!skill) {
            this.addSystem(`Skill not found: ${name}`, "error");
            return;
        }
        const raw = readSkillContent(skill);
        this.openTextModal(`Skill · ${skill.name}`, [
            `Path: ${skill.filePath}`,
            `Base directory: ${skill.directory}`,
            `Source: ${skill.source}`,
            "",
            ...raw.replace(/\r\n/g, "\n").split("\n")
        ]);
    }
    openSkillsModal() {
        if (this.skills.length === 0) {
            this.openTextModal("Skills", [
                "No skills installed.",
                "",
                "Skill directories:",
                ...formatSkillDirectories(this.workspace).map((directory) => `  ${directory}`),
                "",
                "Create a skill file at <directory>/<name>/SKILL.md:",
                "  ---",
                "  name: my-skill",
                "  description: When and how to use this skill",
                "  ---",
                "",
                "The agent sees installed skills in its system prompt and can load them with load_skill.",
                "Use Reload Skills after adding new skill files."
            ]);
            return;
        }
        const options = this.skills.map((skill) => ({
            id: skill.name,
            label: skill.name,
            detail: skill.description,
            action: () => {
                this.showSkill(skill.name);
            }
        }));
        options.push({
            id: "reload",
            label: "Reload Skills",
            detail: "Rescan skill directories",
            action: () => {
                this.reloadSkills();
                this.addSystem(`Skills reloaded: ${this.skills.length} loaded`, "success");
                this.openSkillsModal();
            }
        });
        this.modal = {
            type: "options",
            title: `Skills (${this.skills.length})`,
            options,
            selected: 0,
            scroll: 0
        };
        this.render();
    }
    openSettingsModal() {
        const meta = PROVIDERS[this.currentProvider];
        const options = [
            {
                id: "provider",
                label: "Provider",
                detail: `${meta.label} (${this.currentProvider})`,
                action: () => {
                    this.openProviderModal();
                }
            },
            {
                id: "model",
                label: "Model",
                detail: this.runtime.model,
                action: () => {
                    this.openModelModal();
                }
            },
            {
                id: "thinking",
                label: `Thinking ${this.runtime.thinking ? "[on]" : "[off]"}`,
                detail: "Reasoning and thinking blocks",
                action: () => {
                    if (!this.guardIdle()) {
                        return;
                    }
                    void this.toggleThink().then(() => this.openSettingsModal());
                }
            },
            {
                id: "auto",
                label: `Auto-approve commands ${this.autoApprove ? "[on]" : "[off]"}`,
                detail: "Persisted shell auto-approval",
                action: () => {
                    if (!this.guardIdle()) {
                        return;
                    }
                    void this.toggleAuto().then(() => this.openSettingsModal());
                }
            },
            {
                id: "always",
                label: `Session Always Allow ${this.sessionAlwaysAllow ? "[on]" : "[off]"}`,
                detail: "Allow commands for this conversation only",
                action: () => {
                    if (!this.guardIdle()) {
                        return;
                    }
                    this.sessionAlwaysAllow = !this.sessionAlwaysAllow;
                    this.syncAutoApprove();
                    this.addSystem(`Session Always Allow ${this.sessionAlwaysAllow ? "enabled" : "disabled"}`, "success");
                    this.openSettingsModal();
                }
            },
            {
                id: "workspace",
                label: "Workspace",
                detail: this.workspace,
                action: () => {
                    this.openTextModal("Workspace", [
                        this.workspace,
                        "",
                        "Change the workspace with /cwd <path>.",
                        "Skills are reloaded when the workspace changes."
                    ]);
                }
            },
            {
                id: "chats",
                label: "Conversations",
                detail: `${listConversations().length} saved · open chat history`,
                action: () => {
                    this.openChatsModal();
                }
            },
            {
                id: "keys",
                label: "API Keys",
                detail: "View and save provider keys",
                action: () => {
                    this.openKeysModal();
                }
            },
            {
                id: "skills",
                label: "Skills",
                detail: `${this.skills.length} loaded`,
                action: () => {
                    this.openSkillsModal();
                }
            },
            {
                id: "tools",
                label: "Tools",
                detail: `${TOOL_DEFS.length} tools available`,
                action: () => {
                    this.openToolsModal();
                }
            },
            {
                id: "system",
                label: "System Information",
                detail: "OS, CPU, memory, shell, git",
                action: () => {
                    this.openSystemModal();
                }
            },
            {
                id: "config",
                label: "Configuration",
                detail: CONFIG_FILE,
                action: () => {
                    this.openConfigModal();
                }
            },
            {
                id: "about",
                label: "About ZynoxCode",
                detail: `${APP_NAME} ${getAppVersion()} by ${DEVELOPER}`,
                action: () => {
                    this.openAboutModal();
                }
            }
        ];
        this.modal = {
            type: "options",
            title: "Settings",
            options,
            selected: 0,
            scroll: 0
        };
        this.render();
    }
    serializeTranscript() {
        return this.transcript.map((block) => {
            const record = {
                id: block.id,
                kind: block.kind,
                expanded: block.expanded === true
            };
            if (block.text !== undefined) {
                record.text = block.text;
            }
            if (block.label !== undefined) {
                record.label = block.label;
            }
            if (block.tone !== undefined) {
                record.tone = block.tone;
            }
            if (block.toolName !== undefined) {
                record.toolName = block.toolName;
            }
            if (block.toolSummary !== undefined) {
                record.toolSummary = block.toolSummary;
            }
            if (block.toolResultSummary !== undefined) {
                record.toolResultSummary = block.toolResultSummary;
            }
            if (block.toolOk !== undefined) {
                record.toolOk = block.toolOk;
            }
            if (block.toolContent !== undefined) {
                record.toolContent = block.toolContent;
            }
            if (block.toolPendingLabel !== undefined) {
                record.toolPendingLabel = block.toolPendingLabel;
            }
            if (block.toolPreview !== undefined) {
                record.toolPreview = block.toolPreview;
            }
            return record;
        });
    }
    deserializeTranscript(raw) {
        if (!Array.isArray(raw)) {
            return [];
        }
        const blocks = [];
        for (const item of raw) {
            if (!item || typeof item !== "object") {
                continue;
            }
            const record = item;
            const kind = record.kind;
            if (kind !== "banner" &&
                kind !== "user" &&
                kind !== "thinking" &&
                kind !== "assistant" &&
                kind !== "tool" &&
                kind !== "system") {
                continue;
            }
            const block = { id: 0, kind, version: 1, toolPending: false };
            if (typeof record.text === "string") {
                block.text = record.text;
            }
            if (typeof record.label === "string") {
                block.label = record.label;
            }
            if (record.tone === "info" || record.tone === "success" || record.tone === "warning" || record.tone === "error") {
                block.tone = record.tone;
            }
            if (typeof record.toolName === "string") {
                block.toolName = record.toolName;
            }
            if (typeof record.toolSummary === "string") {
                block.toolSummary = record.toolSummary;
            }
            if (typeof record.toolResultSummary === "string") {
                block.toolResultSummary = record.toolResultSummary;
            }
            if (typeof record.toolOk === "boolean") {
                block.toolOk = record.toolOk;
            }
            if (typeof record.toolContent === "string") {
                block.toolContent = record.toolContent;
            }
            if (typeof record.toolPendingLabel === "string") {
                block.toolPendingLabel = record.toolPendingLabel;
            }
            if (typeof record.expanded === "boolean") {
                block.expanded = record.expanded;
            }
            if (record.toolPreview && typeof record.toolPreview === "object") {
                const preview = record.toolPreview;
                if (typeof preview.path === "string" &&
                    typeof preview.diff === "string" &&
                    (preview.kind === "create" || preview.kind === "modify" || preview.kind === "delete")) {
                    block.toolPreview = {
                        path: preview.path,
                        kind: preview.kind,
                        diff: preview.diff,
                        additions: typeof preview.additions === "number" ? preview.additions : 0,
                        deletions: typeof preview.deletions === "number" ? preview.deletions : 0
                    };
                }
            }
            blocks.push(block);
        }
        blocks.forEach((block, index) => {
            block.id = index + 1;
        });
        this.nextBlockId = blocks.length + 1;
        return blocks;
    }
    persistConversation() {
        if (this.agent.historyLength() === 0) {
            return;
        }
        const record = {
            id: this.conversationId,
            title: this.conversationTitle,
            createdAt: this.conversationCreatedAt,
            updatedAt: new Date().toISOString(),
            provider: this.currentProvider,
            model: this.runtime.model,
            workspace: this.workspace,
            messages: this.agent.getHistory(),
            transcript: this.serializeTranscript()
        };
        saveConversation(record);
    }
    fallbackConversationTitle(text) {
        const clean = text.replace(/\s+/g, " ").trim();
        return clean ? clean.slice(0, 48) : "New Chat";
    }
    cleanConversationTitle(raw) {
        let title = raw
            .replace(/\r?\n/g, " ")
            .replace(/^title\s*:\s*/i, "")
            .replace(/^["'`]+|["'`]+$/g, "")
            .replace(/[.!?]+$/g, "")
            .replace(/\s+/g, " ")
            .trim();
        if (title.length > 64) {
            title = `${title.slice(0, 61).trim()}...`;
        }
        return title;
    }
    async generateConversationTitle(firstMessage) {
        const convId = this.conversationId;
        if (this.titleAbort) {
            this.titleAbort.abort();
        }
        const controller = new AbortController();
        this.titleAbort = controller;
        let title = "";
        try {
            const titleRuntime = { ...this.runtime, thinking: false };
            const reply = await chat(titleRuntime, [
                {
                    role: "system",
                    content: "You create concise conversation titles. Reply with only a short title in English, 2 to 6 words, no quotes, no trailing punctuation."
                },
                {
                    role: "user",
                    content: `Create a short title for a conversation that starts with this message:\n\n${firstMessage}`
                }
            ], [], controller.signal);
            title = this.cleanConversationTitle(reply.content);
        }
        catch {
            title = "";
        }
        finally {
            if (this.titleAbort === controller) {
                this.titleAbort = null;
            }
        }
        if (this.conversationId !== convId) {
            return;
        }
        if (!title) {
            title = this.fallbackConversationTitle(firstMessage);
        }
        this.conversationTitle = title;
        this.persistConversation();
        this.render();
    }
    startNewConversation(skipPersist = false) {
        if (this.busy) {
            this.addSystem("Agent is working. Please wait or cancel before starting a new chat.", "warning");
            return;
        }
        if (!skipPersist) {
            this.persistConversation();
        }
        if (this.titleAbort) {
            this.titleAbort.abort();
            this.titleAbort = null;
        }
        this.agent.clear();
        this.sessionAlwaysAllow = false;
        this.syncAutoApprove();
        this.conversationId = createConversationId();
        this.conversationTitle = "";
        this.conversationCreatedAt = new Date().toISOString();
        this.transcript = [this.makeBlock({ kind: "banner" })];
        this.followBottom = true;
        this.scrollTop = 0;
        this.totalLines = 0;
        this.render();
    }
    loadConversationById(id) {
        if (this.busy) {
            this.addSystem("Agent is working. Please wait or cancel before switching conversations.", "warning");
            return;
        }
        const record = loadConversation(id);
        if (!record) {
            this.addSystem("Conversation not found or could not be read.", "error");
            return;
        }
        this.persistConversation();
        if (this.titleAbort) {
            this.titleAbort.abort();
            this.titleAbort = null;
        }
        this.agent.clear();
        this.sessionAlwaysAllow = false;
        this.syncAutoApprove();
        this.conversationId = record.id;
        this.conversationTitle = record.title || "New Chat";
        this.conversationCreatedAt = record.createdAt || new Date().toISOString();
        this.agent.setHistory(record.messages);
        const blocks = this.deserializeTranscript(record.transcript);
        this.transcript = blocks.length > 0 ? blocks : [this.makeBlock({ kind: "banner" })];
        if (record.workspace && fs.existsSync(record.workspace) && fs.statSync(record.workspace).isDirectory()) {
            this.workspace = record.workspace;
            this.agent.setWorkspace(this.workspace);
            this.ctx.root = this.workspace;
            this.reloadSkills();
        }
        if (record.provider && isProviderId(record.provider)) {
            this.currentProvider = record.provider;
            this.runtime = getRuntime(this.config, record.provider, record.model || undefined);
            this.agent.updateRuntime(this.runtime);
            this.invalidateAllBanners();
        }
        this.followBottom = true;
        this.scrollTop = 0;
        this.render();
    }
    openChatsModal() {
        const summaries = listConversations();
        const options = [
            {
                id: "new-chat",
                label: "New Chat",
                detail: "Start a fresh conversation",
                action: () => {
                    this.startNewConversation();
                }
            }
        ];
        for (const summary of summaries) {
            const current = summary.id === this.conversationId;
            const when = summary.updatedAt ? summary.updatedAt.replace("T", " ").slice(0, 16) : "";
            const detailParts = [when, `${summary.messageCount} msg${summary.messageCount === 1 ? "" : "s"}`, summary.model].filter((part) => Boolean(part));
            options.push({
                id: summary.id,
                label: `${summary.title || "New Chat"}${current ? " (current)" : ""}`,
                detail: detailParts.join(" · "),
                action: () => {
                    if (summary.id !== this.conversationId) {
                        this.loadConversationById(summary.id);
                    }
                }
            });
        }
        if (this.agent.historyLength() > 0) {
            options.push({
                id: "delete-current",
                label: "Delete Current Conversation",
                detail: "Remove the saved conversation from disk",
                action: () => {
                    deleteConversation(this.conversationId);
                    this.startNewConversation(true);
                }
            });
        }
        this.modal = {
            type: "options",
            title: `Conversations (${summaries.length})`,
            options,
            selected: 0,
            scroll: 0
        };
        this.render();
    }
    async handleSlash(raw) {
        const parts = raw.trim().slice(1).trim().split(/\s+/);
        const command = (parts.shift() ?? "").toLowerCase();
        const rest = parts.filter((part) => part.length > 0);
        switch (command) {
            case "exit":
            case "quit":
                this.exit();
                return;
            case "help":
                this.openHelpModal();
                return;
            case "provider": {
                if (rest.length === 0) {
                    this.openProviderModal();
                    return;
                }
                const target = rest[0].toLowerCase();
                if (!isProviderId(target)) {
                    this.addSystem(`Unknown provider: ${target}. Choose one of: ${PROVIDER_ORDER.join(", ")}`, "error");
                    return;
                }
                await this.switchProvider(target);
                return;
            }
            case "model": {
                if (rest.length === 0) {
                    this.openModelModal();
                    return;
                }
                await this.setModel(rest.join(" "));
                return;
            }
            case "models":
                this.openModelModal();
                return;
            case "key": {
                if (rest.length === 0) {
                    this.openKeysModal();
                    return;
                }
                const target = rest[0].toLowerCase();
                if (!isProviderId(target)) {
                    this.addSystem(`Unknown provider: ${target}. Choose one of: ${PROVIDER_ORDER.join(", ")}`, "error");
                    return;
                }
                if (rest.length === 1) {
                    this.openKeysModal();
                    return;
                }
                const key = rest.slice(1).join(" ").trim();
                if (!key) {
                    this.addSystem("API key is empty", "error");
                    return;
                }
                await this.saveKey(target, key);
                return;
            }
            case "config":
                this.openConfigModal();
                return;
            case "sys":
                this.openSystemModal();
                return;
            case "tools":
                this.openToolsModal();
                return;
            case "clear":
            case "new":
                this.startNewConversation();
                return;
            case "chats":
                this.openChatsModal();
                return;
            case "cwd": {
                if (rest.length === 0) {
                    this.openTextModal("Workspace", [this.workspace]);
                    return;
                }
                if (!this.guardIdle()) {
                    return;
                }
                this.changeWorkspace(rest.join(" "));
                return;
            }
            case "auto":
                if (!this.guardIdle()) {
                    return;
                }
                await this.toggleAuto();
                return;
            case "think":
                if (!this.guardIdle()) {
                    return;
                }
                await this.toggleThink();
                return;
            case "settings":
                this.openSettingsModal();
                return;
            case "skills":
                this.openSkillsModal();
                return;
            case "logo":
                this.transcript.push(this.makeBlock({ kind: "banner" }));
                this.followBottom = true;
                this.render();
                return;
            case "version":
                this.openAboutModal();
                return;
            default:
                this.addSystem(`Unknown command: /${command}. Type /help for the command list.`, "error");
                return;
        }
    }
    scrollBy(delta) {
        const layout = this.layout();
        const maxScroll = Math.max(0, this.totalLines - layout.transcriptRows);
        this.scrollTop = clamp(this.scrollTop + delta, 0, maxScroll);
        this.followBottom = this.scrollTop >= maxScroll;
        this.render();
    }
    scrollToProportional(row) {
        const layout = this.layout();
        const maxScroll = Math.max(0, this.totalLines - layout.transcriptRows);
        const rows = layout.transcriptRows;
        if (rows <= 1) {
            return;
        }
        const relative = clamp((row - 2) / (rows - 1), 0, 1);
        this.scrollTop = Math.round(relative * maxScroll);
        this.followBottom = this.scrollTop >= maxScroll;
        this.render();
    }
    toggleBlock(blockId) {
        const block = this.transcript.find((entry) => entry.id === blockId);
        if (!block) {
            return;
        }
        if (block.kind === "tool" && block.toolContent === undefined) {
            return;
        }
        if (block.kind !== "tool" && block.kind !== "thinking") {
            return;
        }
        block.expanded = !block.expanded;
        block.version += 1;
        this.render();
    }
    clearInput() {
        this.inputChars = [];
        this.cursor = 0;
        this.paletteIndex = 0;
        this.historyIndex = -1;
        this.historyDraft = "";
        this.render();
    }
    setInputRaw(text) {
        this.inputChars = Array.from(text);
        this.cursor = this.inputChars.length;
        this.paletteIndex = 0;
        this.render();
    }
    insertChar(ch) {
        this.inputChars.splice(this.cursor, 0, ch);
        this.cursor += 1;
        this.paletteIndex = 0;
        this.historyIndex = -1;
        this.render();
    }
    historyUp() {
        if (this.history.length === 0) {
            return;
        }
        if (this.historyIndex === -1) {
            this.historyDraft = this.inputText;
            this.historyIndex = this.history.length - 1;
        }
        else if (this.historyIndex > 0) {
            this.historyIndex -= 1;
        }
        this.setInputRaw(this.history[this.historyIndex] ?? "");
    }
    historyDown() {
        if (this.historyIndex === -1) {
            return;
        }
        if (this.historyIndex < this.history.length - 1) {
            this.historyIndex += 1;
            this.setInputRaw(this.history[this.historyIndex] ?? "");
        }
        else {
            this.historyIndex = -1;
            this.setInputRaw(this.historyDraft);
        }
    }
    async submitInput() {
        const text = this.inputText.trim();
        if (!text || this.busy) {
            return;
        }
        const sensitive = text.toLowerCase().startsWith("/key ") && text.trim().split(/\s+/).length >= 3;
        if (!sensitive && this.history[this.history.length - 1] !== text) {
            this.history.push(text);
            if (this.history.length > 200) {
                this.history.shift();
            }
        }
        this.historyIndex = -1;
        this.historyDraft = "";
        this.clearInput();
        if (text.startsWith("/")) {
            try {
                await this.handleSlash(text);
            }
            catch (error) {
                this.addSystem(error instanceof Error ? error.message : String(error), "error");
            }
            return;
        }
        this.followBottom = true;
        const firstMessage = this.agent.historyLength() === 0;
        const runPromise = this.runAgent(text);
        if (firstMessage) {
            void this.generateConversationTitle(text);
        }
        this.persistConversation();
        await runPromise;
        this.persistConversation();
    }
    async runAgent(input) {
        const controller = new AbortController();
        this.abortController = controller;
        this.busy = true;
        this.followBottom = true;
        this.render();
        try {
            await this.agent.send(input, controller.signal);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (controller.signal.aborted || message === "Request cancelled") {
                this.addSystem("Request cancelled", "warning");
            }
            else {
                this.addSystem(message, "error");
            }
        }
        finally {
            this.busy = false;
            this.abortController = null;
            this.spinnerActive = false;
            this.spinnerLabel = "";
            this.drag = null;
            this.render();
        }
    }
    abortCurrent() {
        if (!this.abortController) {
            return;
        }
        this.abortController.abort();
        this.addSystem("Cancelling request…", "warning");
    }
    handleKey(key) {
        if (this.modal) {
            this.handleModalKey(key);
            return;
        }
        if (key.type === "ctrl-c") {
            if (this.busy) {
                this.abortCurrent();
            }
            else if (this.inputChars.length > 0) {
                this.clearInput();
            }
            else {
                this.exit();
            }
            return;
        }
        if (key.type === "escape") {
            if (this.busy) {
                this.abortCurrent();
            }
            else if (this.inputChars.length > 0) {
                this.clearInput();
            }
            return;
        }
        const layout = this.layout();
        if (key.type === "pageup") {
            this.scrollBy(-Math.max(3, layout.transcriptRows - 2));
            return;
        }
        if (key.type === "pagedown") {
            this.scrollBy(Math.max(3, layout.transcriptRows - 2));
            return;
        }
        if (this.busy) {
            return;
        }
        const matches = this.paletteMatches();
        if (matches.length > 0) {
            if (key.type === "up") {
                this.paletteIndex = (this.paletteIndex - 1 + matches.length) % matches.length;
                this.render();
                return;
            }
            if (key.type === "down") {
                this.paletteIndex = (this.paletteIndex + 1) % matches.length;
                this.render();
                return;
            }
            if (key.type === "tab") {
                const item = matches[clamp(this.paletteIndex, 0, matches.length - 1)];
                this.setInputRaw(`${item.name} `);
                return;
            }
            if (key.type === "enter") {
                const item = matches[clamp(this.paletteIndex, 0, matches.length - 1)];
                this.clearInput();
                void this.handleSlash(item.name).catch((error) => {
                    this.addSystem(error instanceof Error ? error.message : String(error), "error");
                });
                return;
            }
        }
        switch (key.type) {
            case "enter":
                void this.submitInput();
                return;
            case "up":
                this.historyUp();
                return;
            case "down":
                this.historyDown();
                return;
            case "left":
                if (this.cursor > 0) {
                    this.cursor -= 1;
                    this.render();
                }
                return;
            case "right":
                if (this.cursor < this.inputChars.length) {
                    this.cursor += 1;
                    this.render();
                }
                return;
            case "home":
            case "ctrl-a":
                if (this.cursor !== 0) {
                    this.cursor = 0;
                    this.render();
                }
                return;
            case "end":
            case "ctrl-e":
                if (this.cursor !== this.inputChars.length) {
                    this.cursor = this.inputChars.length;
                    this.render();
                }
                return;
            case "backspace":
                if (this.cursor > 0) {
                    this.inputChars.splice(this.cursor - 1, 1);
                    this.cursor -= 1;
                    this.paletteIndex = 0;
                    this.historyIndex = -1;
                    this.render();
                }
                return;
            case "delete":
                if (this.cursor < this.inputChars.length) {
                    this.inputChars.splice(this.cursor, 1);
                    this.paletteIndex = 0;
                    this.historyIndex = -1;
                    this.render();
                }
                return;
            case "ctrl-u":
                if (this.cursor > 0) {
                    this.inputChars.splice(0, this.cursor);
                    this.cursor = 0;
                    this.paletteIndex = 0;
                    this.render();
                }
                return;
            case "ctrl-k":
                if (this.cursor < this.inputChars.length) {
                    this.inputChars.splice(this.cursor);
                    this.paletteIndex = 0;
                    this.render();
                }
                return;
            case "ctrl-w": {
                if (this.cursor === 0) {
                    return;
                }
                let start = this.cursor;
                while (start > 0 && this.inputChars[start - 1] === " ") {
                    start -= 1;
                }
                while (start > 0 && this.inputChars[start - 1] !== " ") {
                    start -= 1;
                }
                this.inputChars.splice(start, this.cursor - start);
                this.cursor = start;
                this.paletteIndex = 0;
                this.render();
                return;
            }
            case "tab":
                return;
            case "char":
                this.insertChar(key.char);
                return;
            default:
                return;
        }
    }
    handleData(data) {
        if (this.closed) {
            return;
        }
        this.inputBuffer += data;
        if (this.inputBuffer === "\x1b") {
            if (this.escTimer) {
                clearTimeout(this.escTimer);
            }
            this.escTimer = setTimeout(() => {
                this.escTimer = null;
                if (this.inputBuffer === "\x1b") {
                    this.inputBuffer = "";
                    this.handleKey({ type: "escape" });
                }
            }, 30);
            return;
        }
        if (this.escTimer) {
            clearTimeout(this.escTimer);
            this.escTimer = null;
        }
        this.processInputBuffer();
    }
    processInputBuffer() {
        while (this.inputBuffer.length > 0) {
            const buf = this.inputBuffer;
            if (buf.startsWith("\x1b")) {
                if (buf.length === 1) {
                    return;
                }
                if (buf.startsWith("\x1b[<")) {
                    const match = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(buf);
                    if (!match) {
                        if (buf.length < 16) {
                            return;
                        }
                        this.inputBuffer = buf.slice(1);
                        continue;
                    }
                    this.inputBuffer = buf.slice(match[0].length);
                    this.handleMouse(Number(match[1]), Number(match[2]), Number(match[3]), match[4] === "m");
                    continue;
                }
                if (buf.startsWith("\x1b[")) {
                    const match = /^\x1b\[([0-9;?]*)([A-Za-z~])/.exec(buf);
                    if (!match) {
                        if (buf.length < 16) {
                            return;
                        }
                        this.inputBuffer = buf.slice(1);
                        continue;
                    }
                    this.inputBuffer = buf.slice(match[0].length);
                    this.handleCsi(match[1], match[2]);
                    continue;
                }
                if (buf.startsWith("\x1bO")) {
                    if (buf.length < 3) {
                        return;
                    }
                    const code = buf[2];
                    this.inputBuffer = buf.slice(3);
                    this.handleSs3(code);
                    continue;
                }
                this.inputBuffer = buf.slice(1);
                this.handleKey({ type: "escape" });
                continue;
            }
            const cp = buf.codePointAt(0);
            if (cp === undefined) {
                return;
            }
            const ch = String.fromCodePoint(cp);
            this.inputBuffer = buf.slice(ch.length);
            this.handleChar(ch);
        }
    }
    handleCsi(params, final) {
        if (params === "5" && final === "~") {
            this.handleKey({ type: "pageup" });
            return;
        }
        if (params === "6" && final === "~") {
            this.handleKey({ type: "pagedown" });
            return;
        }
        if ((params === "1" || params === "7") && final === "~") {
            this.handleKey({ type: "home" });
            return;
        }
        if ((params === "4" || params === "8") && final === "~") {
            this.handleKey({ type: "end" });
            return;
        }
        if (params === "3" && final === "~") {
            this.handleKey({ type: "delete" });
            return;
        }
        if (final === "A") {
            this.handleKey({ type: "up" });
            return;
        }
        if (final === "B") {
            this.handleKey({ type: "down" });
            return;
        }
        if (final === "C") {
            this.handleKey({ type: "right" });
            return;
        }
        if (final === "D") {
            this.handleKey({ type: "left" });
            return;
        }
        if (final === "H") {
            this.handleKey({ type: "home" });
            return;
        }
        if (final === "F") {
            this.handleKey({ type: "end" });
            return;
        }
        if (final === "Z") {
            this.handleKey({ type: "tab" });
        }
    }
    handleSs3(code) {
        if (code === "A") {
            this.handleKey({ type: "up" });
        }
        else if (code === "B") {
            this.handleKey({ type: "down" });
        }
        else if (code === "C") {
            this.handleKey({ type: "right" });
        }
        else if (code === "D") {
            this.handleKey({ type: "left" });
        }
        else if (code === "H") {
            this.handleKey({ type: "home" });
        }
        else if (code === "F") {
            this.handleKey({ type: "end" });
        }
    }
    handleChar(ch) {
        if (ch === "\r" || ch === "\n") {
            this.handleKey({ type: "enter" });
            return;
        }
        if (ch === "\x7f" || ch === "\x08") {
            this.handleKey({ type: "backspace" });
            return;
        }
        if (ch === "\t") {
            this.handleKey({ type: "tab" });
            return;
        }
        if (ch === "\x03") {
            this.handleKey({ type: "ctrl-c" });
            return;
        }
        if (ch === "\x01") {
            this.handleKey({ type: "ctrl-a" });
            return;
        }
        if (ch === "\x05") {
            this.handleKey({ type: "ctrl-e" });
            return;
        }
        if (ch === "\x15") {
            this.handleKey({ type: "ctrl-u" });
            return;
        }
        if (ch === "\x0b") {
            this.handleKey({ type: "ctrl-k" });
            return;
        }
        if (ch === "\x17") {
            this.handleKey({ type: "ctrl-w" });
            return;
        }
        const cp = ch.codePointAt(0) ?? 0;
        if (cp < 32) {
            return;
        }
        this.handleKey({ type: "char", char: ch });
    }
    handleMouse(b, x, y, release) {
        const col = x - 1;
        const row = y - 1;
        if (release) {
            this.drag = null;
            return;
        }
        const button = b & 3;
        const motion = (b & 32) !== 0;
        const wheel = (b & 64) !== 0;
        if (wheel) {
            const delta = (b & 1) === 0 ? -3 : 3;
            if (this.modal) {
                this.modalScrollBy(delta);
            }
            else {
                this.scrollBy(delta);
            }
            return;
        }
        if (button !== 0 && !motion) {
            return;
        }
        if (motion) {
            if (!this.drag) {
                return;
            }
            const layout = this.layout();
            if (this.drag.type === "scrollbar") {
                this.scrollToProportional(row);
            }
            else if (this.drag.type === "transcript") {
                const maxScroll = Math.max(0, this.totalLines - layout.transcriptRows);
                this.scrollTop = clamp(this.drag.startScroll + (this.drag.startY - row), 0, maxScroll);
                this.followBottom = this.scrollTop >= maxScroll;
                this.render();
            }
            return;
        }
        if (this.modal) {
            const hit = this.findHit(col, row);
            if (hit) {
                hit.action();
                return;
            }
            if (this.modal.type !== "confirm") {
                const geo = this.modalGeometry(this.modal);
                const inside = col >= geo.col && col < geo.col + geo.boxW && row >= geo.row && row < geo.row + geo.boxH;
                if (!inside) {
                    this.closeModal();
                }
            }
            return;
        }
        const layout = this.layout();
        if (col >= layout.scrollbarCol && row >= 2 && row < 2 + layout.transcriptRows) {
            this.drag = { type: "scrollbar", startY: row, startScroll: this.scrollTop };
            this.scrollToProportional(row);
            return;
        }
        const hit = this.findHit(col, row);
        if (hit) {
            hit.action();
            return;
        }
        if (row >= 2 && row < 2 + layout.transcriptRows) {
            this.drag = { type: "transcript", startY: row, startScroll: this.scrollTop };
        }
    }
}
