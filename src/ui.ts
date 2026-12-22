import readline from "node:readline";
import { APP_NAME, DEVELOPER, GITHUB_URL } from "./constants.js";
import { LOGO_FULL, LOGO_SMALL } from "./logo.js";
import type { ConfirmDecision, ToolResult } from "./types.js";
import { getAppVersion } from "./version.js";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

type Styler = (text: string) => string;

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16)
  ];
}

function mixHex(a: string, b: string, t: number): [number, number, number] {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return [
    Math.round(r1 + (r2 - r1) * t),
    Math.round(g1 + (g2 - g1) * t),
    Math.round(b1 + (b2 - b1) * t)
  ];
}

export class TerminalUI {
  private readonly colorEnabled: boolean;
  private readonly trueColor: boolean;
  private readonly columns: number;
  private rl: readline.Interface | null = null;
  private closed = false;
  private spinnerTimer: NodeJS.Timeout | null = null;
  private spinnerStarted = 0;
  private busy = false;
  private pendingQuestion = false;
  private streamThinkingBuffer = "";
  private streamResponseBuffer = "";
  private terminalMode = false;
  private lineQueue: string[] = [];
  private lineWaiters: Array<(value: string | null) => void> = [];
  private inputEnded = false;
  private interruptHandler: (() => void) | null = null;

  constructor() {
    const force = process.env.FORCE_COLOR;
    const isTty = Boolean(process.stdout.isTTY);
    this.colorEnabled = force !== undefined ? force !== "0" : !process.env.NO_COLOR && isTty;
    const colorTerm = (process.env.COLORTERM ?? "").toLowerCase();
    this.trueColor = this.colorEnabled && (colorTerm.includes("truecolor") || colorTerm.includes("24bit"));
    this.columns = process.stdout.columns && process.stdout.columns > 0 ? process.stdout.columns : 80;
  }

  private style(code: string): Styler {
    return (text: string): string => (this.colorEnabled ? `\x1b[${code}m${text}\x1b[0m` : text);
  }

  bold: Styler = (text) => this.style("1")(text);
  dim: Styler = (text) => this.style("2")(text);
  italic: Styler = (text) => this.style("3")(text);
  red: Styler = (text) => this.style("31")(text);
  green: Styler = (text) => this.style("32")(text);
  yellow: Styler = (text) => this.style("33")(text);
  blue: Styler = (text) => this.style("34")(text);
  magenta: Styler = (text) => this.style("35")(text);
  cyan: Styler = (text) => this.style("36")(text);
  gray: Styler = (text) => this.style("90")(text);
  white: Styler = (text) => this.style("37")(text);

  private gradientLine(line: string): string {
    if (!this.colorEnabled) {
      return line;
    }
    if (!this.trueColor) {
      return this.cyan(line);
    }
    const chars = Array.from(line);
    const width = Math.max(1, chars.length - 1);
    let output = "";
    chars.forEach((char, index) => {
      const t = index / width;
      let rgb: [number, number, number];
      if (t < 0.5) {
        rgb = mixHex("#38bdf8", "#818cf8", t * 2);
      } else {
        rgb = mixHex("#818cf8", "#c084fc", (t - 0.5) * 2);
      }
      output += `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m${char}`;
    });
    return `${output}\x1b[0m`;
  }

  write(text: string): void {
    process.stdout.write(text);
  }

  line(text = ""): void {
    this.write(`${text}\n`);
  }

  printBanner(): void {
    const wide = this.columns >= LOGO_FULL[0].length + 2;
    const logo = wide ? LOGO_FULL : LOGO_SMALL;
    this.line();
    for (const rawLine of logo) {
      const plain = rawLine.replace(/\s+$/, "");
      this.line(` ${this.gradientLine(plain)}`);
    }
  }

  printWelcome(info: { provider: string; model: string; workspace: string; keySet: boolean; autoApprove: boolean }): void {
    this.line();
    this.line(`  ${this.bold(this.gradientText(`${APP_NAME} ${getAppVersion()}`))}  ${this.dim("Terminal AI Agent")}`);
    this.line(`  ${this.dim(`by ${DEVELOPER}`)}  ${this.dim("·")}  ${this.dim(GITHUB_URL)}`);
    this.line();
    const keyLabel = info.keySet ? this.green("configured") : this.yellow("missing");
    this.line(`  ${this.gray("Provider ")} ${this.cyan(info.provider)} ${this.dim("·")} ${this.cyan(info.model)} ${this.dim("· key")} ${keyLabel}`);
    this.line(`  ${this.gray("Workspace")} ${info.workspace}`);
    this.line(
      `  ${this.gray("Commands ")} ${this.green(info.autoApprove ? "auto-approve" : "confirm")} ${this.dim("· /help for commands · /provider to switch · /exit to quit")}`
    );
    if (!info.keySet) {
      this.line();
      this.line(`  ${this.yellow("No API key detected for this provider.")}`);
      this.line(`  ${this.dim("Set an environment variable or run /provider <name>, then /key <provider> <api_key>.")}`);
    }
    this.line();
  }

  private gradientText(text: string): string {
    if (!this.colorEnabled) {
      return text;
    }
    if (!this.trueColor) {
      return this.cyan(text);
    }
    const chars = Array.from(text);
    const width = Math.max(1, chars.length - 1);
    let output = "";
    chars.forEach((char, index) => {
      const rgb = mixHex("#38bdf8", "#c084fc", index / width);
      output += `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m${char}`;
    });
    return `${output}\x1b[0m`;
  }

  printUser(text: string): void {
    this.line();
    this.line(`  ${this.magenta("●")} ${this.bold("You")}`);
    const lines = text.split("\n");
    for (const item of lines) {
      this.line(`  ${item}`);
    }
  }

  formatInline(text: string): string {
    const segments = text.split(/(`[^`]+`)/g);
    return segments
      .map((segment) => {
        if (segment.length >= 2 && segment.startsWith("`") && segment.endsWith("`")) {
          return this.cyan(segment.slice(1, -1));
        }
        return segment
          .replace(/\*\*([^*]+)\*\*/g, (_match, content: string) => this.bold(content))
          .replace(/__([^_]+)__/g, (_match, content: string) => this.bold(content))
          .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, url: string) => `${this.underline(label)} ${this.dim(url)}`);
      })
      .join("");
  }

  underline: Styler = (text) => this.style("4")(text);

  beginReasoning(): void {
    this.streamThinkingBuffer = "";
  }

  appendReasoning(text: string): void {
    this.streamThinkingBuffer += text;
  }

  endReasoning(text: string): void {
    this.streamThinkingBuffer = "";
    if (text.trim()) {
      this.printThinking(text);
    }
  }

  beginResponse(_label: string): void {
    this.streamResponseBuffer = "";
  }

  appendResponse(text: string): void {
    this.streamResponseBuffer += text;
  }

  endResponse(text: string, label: string): void {
    this.streamResponseBuffer = "";
    if (text.trim()) {
      this.printAssistant(text, label);
    }
  }

  printThinking(text: string): void {
    this.stopSpinner();
    this.line();
    this.line(`  ${this.magenta("✻")} ${this.bold("Thinking")}`);
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const limit = 80;
    for (let index = 0; index < Math.min(limit, lines.length); index += 1) {
      this.line(`  ${this.italic(this.gray(lines[index]))}`);
    }
    if (lines.length > limit) {
      this.line(`  ${this.dim(`… ${lines.length - limit} more thinking lines`)}`);
    }
  }

  printAssistant(text: string, label: string): void {
    this.stopSpinner();
    this.line();
    this.line(`  ${this.cyan("●")} ${this.bold(APP_NAME)} ${this.dim(`· ${label}`)}`);
    this.renderMarkdown(text);
  }

  renderMarkdown(text: string): void {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    let inFence = false;
    let fenceLanguage = "";
    let fenceLines: string[] = [];
    const flushFence = (): void => {
      const header = fenceLanguage ? ` ${this.dim(fenceLanguage)}` : "";
      this.line(`  ${this.cyan("╭─")}${header}`);
      for (const codeLine of fenceLines) {
        this.line(`  ${this.cyan("│")} ${this.white(codeLine)}`);
      }
      this.line(`  ${this.cyan("╰─")}`);
    };
    for (const rawLine of lines) {
      const trimmed = rawLine.trimStart();
      if (trimmed.startsWith("```")) {
        if (inFence) {
          flushFence();
          inFence = false;
          fenceLanguage = "";
          fenceLines = [];
        } else {
          inFence = true;
          fenceLanguage = trimmed.slice(3).trim();
          fenceLines = [];
        }
        continue;
      }
      if (inFence) {
        fenceLines.push(rawLine);
        continue;
      }
      if (!rawLine.trim()) {
        this.line();
        continue;
      }
      const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        this.line(`  ${this.bold(this.gradientText(heading[2]))}`);
        continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        this.line(`  ${this.gray("────────")}`);
        continue;
      }
      if (/^([-*+]|\d+\.)\s+/.test(trimmed)) {
        const bulletMatch = trimmed.match(/^([-*+]|\d+\.)\s+(.*)$/);
        if (bulletMatch) {
          this.line(`  ${this.cyan(bulletMatch[1])} ${this.formatInline(bulletMatch[2])}`);
          continue;
        }
      }
      if (trimmed.startsWith(">")) {
        this.line(`  ${this.gray("│")} ${this.dim(this.formatInline(trimmed.replace(/^>\s?/, "")))}`);
        continue;
      }
      this.line(`  ${this.formatInline(rawLine)}`);
    }
    if (inFence) {
      flushFence();
    }
  }

  printToolCall(name: string, summary: string): void {
    this.stopSpinner();
    const detail = summary ? this.dim(` ${summary}`) : "";
    this.line();
    this.line(`  ${this.yellow("⚙")} ${this.bold(name)}${detail}`);
  }

  printToolResult(result: ToolResult): void {
    const summary = result.summary ?? (result.content.split("\n")[0] ?? "").slice(0, 100);
    if (result.ok) {
      this.line(`  ${this.green("✓")} ${this.dim(summary)}`);
    } else {
      this.line(`  ${this.red("✗")} ${this.red(summary)}`);
    }
    const preview = result.preview;
    if (preview && preview.diff) {
      this.line(
        `  ${this.gray(`± ${preview.path}`)} ${this.green(`+${preview.additions}`)} ${this.red(`-${preview.deletions}`)}`
      );
      const diffLines = preview.diff.split("\n");
      const limit = 18;
      for (let index = 0; index < Math.min(limit, diffLines.length); index += 1) {
        const item = diffLines[index];
        let styled: string;
        if (item.startsWith("+++") || item.startsWith("---")) {
          styled = this.gray(item);
        } else if (item.startsWith("@@")) {
          styled = this.cyan(item);
        } else if (item.startsWith("+")) {
          styled = this.green(item);
        } else if (item.startsWith("-")) {
          styled = this.red(item);
        } else {
          styled = this.dim(item);
        }
        this.line(`  ${styled}`);
      }
      if (diffLines.length > limit) {
        this.line(`  ${this.dim(`… ${diffLines.length - limit} more diff lines`)}`);
      }
    }
  }

  printSuccess(message: string): void {
    this.line(`  ${this.green("✓")} ${message}`);
  }

  printError(message: string): void {
    this.line(`  ${this.red("✗")} ${message}`);
  }

  printWarning(message: string): void {
    this.line(`  ${this.yellow("!")} ${message}`);
  }

  printInfo(message: string): void {
    this.line(`  ${this.cyan("›")} ${message}`);
  }

  printBlock(title: string, content: string): void {
    this.line();
    this.line(`  ${this.bold(title)}`);
    for (const item of content.split("\n")) {
      this.line(`  ${item}`);
    }
  }

  startSpinner(label: string): void {
    if (this.spinnerTimer) {
      return;
    }
    this.spinnerStarted = Date.now();
    if (!this.colorEnabled || !process.stdout.isTTY) {
      this.spinnerTimer = setInterval(() => undefined, 1000000);
      return;
    }
    let frame = 0;
    const render = (): void => {
      const elapsed = ((Date.now() - this.spinnerStarted) / 1000).toFixed(1);
      const symbol = SPINNER_FRAMES[frame % SPINNER_FRAMES.length];
      frame += 1;
      this.write(`\r\x1b[2K  ${this.cyan(symbol)} ${this.dim(label)} ${this.gray(`${elapsed}s`)}`);
    };
    render();
    this.spinnerTimer = setInterval(render, 90);
  }

  stopSpinner(): void {
    if (!this.spinnerTimer) {
      return;
    }
    clearInterval(this.spinnerTimer);
    this.spinnerTimer = null;
    if (this.colorEnabled && process.stdout.isTTY) {
      this.write("\r\x1b[2K");
    }
  }

  setBusy(value: boolean): void {
    this.busy = value;
  }

  isBusy(): boolean {
    return this.busy;
  }

  setInterruptHandler(handler: () => void): void {
    this.interruptHandler = handler;
  }

  init(): void {
    if (this.rl) {
      return;
    }
    const terminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
    this.terminalMode = terminal;
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal,
      historySize: 1000,
      removeHistoryDuplicates: true
    });
    if (!terminal) {
      this.rl.on("line", (line) => {
        const waiter = this.lineWaiters.shift();
        if (waiter) {
          waiter(line);
        } else {
          this.lineQueue.push(line);
        }
      });
    }
    this.rl.on("SIGINT", () => {
      if (this.interruptHandler) {
        this.interruptHandler();
      }
    });
    this.rl.on("close", () => {
      this.inputEnded = true;
      if (this.terminalMode) {
        this.closed = true;
      }
      while (this.lineWaiters.length > 0) {
        const waiter = this.lineWaiters.shift();
        if (waiter) {
          waiter(null);
        }
      }
    });
  }

  promptString(): string {
    if (!this.colorEnabled) {
      return "❯ ";
    }
    return `\x1b[1;36m❯\x1b[0m `;
  }

  ask(prompt: string): Promise<string | null> {
    if (!this.rl) {
      return Promise.resolve(null);
    }
    if (!this.terminalMode) {
      this.write(`${prompt.trimEnd()}\n`);
      if (this.lineQueue.length > 0) {
        return Promise.resolve(this.lineQueue.shift() ?? null);
      }
      if (this.inputEnded || this.closed) {
        return Promise.resolve(null);
      }
      this.pendingQuestion = true;
      return new Promise((resolve) => {
        this.lineWaiters.push((value) => {
          this.pendingQuestion = false;
          resolve(value);
        });
      });
    }
    if (this.closed) {
      return Promise.resolve(null);
    }
    const iface = this.rl;
    this.pendingQuestion = true;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value: string | null): void => {
        if (settled) {
          return;
        }
        settled = true;
        this.pendingQuestion = false;
        iface.removeListener("close", onClose);
        resolve(value);
      };
      const onClose = (): void => {
        finish(null);
      };
      iface.once("close", onClose);
      iface.question(prompt, (answer) => {
        finish(answer);
      });
    });
  }

  hasPendingQuestion(): boolean {
    return this.pendingQuestion;
  }

  async confirm(question: string): Promise<ConfirmDecision> {
    this.stopSpinner();
    const answer = await this.ask(`  ${this.yellow("?")} ${question} ${this.dim("[y/N/a]")} `);
    if (answer === null) {
      return "no";
    }
    const normalized = answer.trim().toLowerCase();
    if (normalized === "y" || normalized === "yes") {
      return "yes";
    }
    if (normalized === "a" || normalized === "always") {
      return "always";
    }
    return "no";
  }

  isClosed(): boolean {
    return this.closed;
  }

  close(): void {
    this.stopSpinner();
    this.closed = true;
    if (this.rl) {
      this.rl.close();
    }
    while (this.lineWaiters.length > 0) {
      const waiter = this.lineWaiters.shift();
      if (waiter) {
        waiter(null);
      }
    }
  }
}
