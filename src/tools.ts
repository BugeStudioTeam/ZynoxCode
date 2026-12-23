import fsp from "node:fs/promises";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { MAX_TOOL_OUTPUT } from "./constants.js";
import { computeUnifiedDiff } from "./diff.js";
import { findSkill, readSkillContent } from "./skills.js";
import type { Skill } from "./skills.js";
import { gatherSystemInfo, formatSystemInfo } from "./system.js";
import type { ConfirmDecision, FilePreview, ToolDef, ToolResult } from "./types.js";

export interface ToolContext {
  root: string;
  allowOutside: boolean;
  autoApprove: boolean;
  readOnlyRoots?: string[];
  skills?: Skill[];
  confirm: (description: string) => Promise<ConfirmDecision>;
}

const IGNORED_NAMES = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".cache",
  ".turbo",
  ".venv",
  "venv",
  "__pycache__",
  "coverage",
  ".idea",
  ".gradle"
]);

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "read_file",
    description: "Read the contents of a text file. Optionally limit to a 1-indexed inclusive line range.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the file, relative to the workspace or absolute." },
        start_line: { type: "number", description: "First line to return (1-indexed, inclusive)." },
        end_line: { type: "number", description: "Last line to return (1-indexed, inclusive)." }
      },
      required: ["path"]
    }
  },
  {
    name: "write_file",
    description: "Create or overwrite a file with the given content. Creates parent directories automatically.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the file." },
        content: { type: "string", description: "Full content to write to the file." }
      },
      required: ["path", "content"]
    }
  },
  {
    name: "edit_file",
    description: "Replace an exact text fragment in a file with new text. Fails if the fragment is not found or is ambiguous.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the file." },
        old_string: { type: "string", description: "Exact text to find in the file." },
        new_string: { type: "string", description: "Replacement text." },
        replace_all: { type: "boolean", description: "Replace every occurrence instead of requiring a unique match." }
      },
      required: ["path", "old_string", "new_string"]
    }
  },
  {
    name: "delete_path",
    description: "Delete a file or directory inside the workspace.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to delete." },
        recursive: { type: "boolean", description: "Required to delete a non-empty directory." }
      },
      required: ["path"]
    }
  },
  {
    name: "move_path",
    description: "Move or rename a file or directory.",
    parameters: {
      type: "object",
      properties: {
        source: { type: "string", description: "Existing path." },
        destination: { type: "string", description: "New path." }
      },
      required: ["source", "destination"]
    }
  },
  {
    name: "create_directory",
    description: "Create a directory and any missing parent directories.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Directory path to create." }
      },
      required: ["path"]
    }
  },
  {
    name: "list_files",
    description: "List files and directories in the workspace. Supports recursive listing with a depth limit.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Directory to list. Defaults to the workspace root." },
        recursive: { type: "boolean", description: "List nested directories recursively." },
        max_depth: { type: "number", description: "Maximum recursion depth when recursive is true. Defaults to 4." }
      }
    }
  },
  {
    name: "find_files",
    description: "Find files by glob pattern such as '*.ts', 'src/**/*.json', or '*config*'.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Glob pattern matched against the relative path and file name." },
        path: { type: "string", description: "Directory to search. Defaults to the workspace root." }
      },
      required: ["pattern"]
    }
  },
  {
    name: "search_files",
    description: "Search file contents with a regular expression and return matching lines with file and line numbers.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Regular expression to search for." },
        path: { type: "string", description: "Directory or file to search. Defaults to the workspace root." },
        glob: { type: "string", description: "Optional glob filter for file paths, for example '*.ts'." },
        ignore_case: { type: "boolean", description: "Case-insensitive search when true." }
      },
      required: ["pattern"]
    }
  },
  {
    name: "load_skill",
    description: "Load the full instructions for an available skill by name. Use this when a task matches a listed skill and follow the skill instructions.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Exact skill name or a unique part of the skill name." }
      },
      required: ["name"]
    }
  },
  {
    name: "run_command",
    description: "Execute a shell command in the workspace directory and return exit code, stdout, and stderr.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command to execute." },
        timeout_ms: { type: "number", description: "Timeout in milliseconds. Defaults to 120000, maximum 600000." }
      },
      required: ["command"]
    }
  },
  {
    name: "system_info",
    description: "Report operating system, kernel, architecture, CPU, memory, shell, node version, workspace, and git branch.",
    parameters: {
      type: "object",
      properties: {}
    }
  }
];

function isWithin(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function realPathForCheck(target: string): string {
  let current = path.resolve(target);
  const tail: string[] = [];
  while (true) {
    let stat: fs.Stats | null = null;
    try {
      stat = fs.lstatSync(current);
    } catch {
      stat = null;
    }
    if (stat) {
      try {
        const real = fs.realpathSync(current);
        return tail.length > 0 ? path.join(real, ...tail) : real;
      } catch {
        if (stat.isSymbolicLink()) {
          throw new Error(`Path contains an unresolved symlink: ${current}`);
        }
        throw new Error(`Unable to resolve path: ${target}`);
      }
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(target);
    }
    tail.unshift(path.basename(current));
    current = parent;
  }
}

function resolvePath(ctx: ToolContext, input: string, mode: "read" | "write" = "write"): string {
  const raw = input && input.trim() ? input.trim() : ".";
  const target = path.resolve(ctx.root, raw);
  if (ctx.allowOutside) {
    return target;
  }
  const realTarget = realPathForCheck(target);
  const realWorkspace = realPathForCheck(ctx.root);
  const readOnlyRoots = (ctx.readOnlyRoots ?? []).map((root) => realPathForCheck(root));
  if (mode === "write") {
    if (readOnlyRoots.some((root) => isWithin(root, realTarget))) {
      throw new Error(`Path is read-only: ${input}`);
    }
    if (!isWithin(realWorkspace, realTarget)) {
      throw new Error(`Path escapes the workspace: ${input}`);
    }
    return target;
  }
  const readRoots = [realWorkspace, ...readOnlyRoots];
  if (!readRoots.some((root) => isWithin(root, realTarget))) {
    throw new Error(`Path escapes the workspace: ${input}`);
  }
  return target;
}

async function confirmToolAction(
  ctx: ToolContext,
  description: string,
  rejectedSummary = "rejected"
): Promise<ToolResult | null> {
  if (ctx.autoApprove) {
    return null;
  }
  const decision = await ctx.confirm(description);
  if (decision === "no") {
    return { ok: false, content: "Action was rejected by the user", summary: rejectedSummary };
  }
  if (decision === "always") {
    ctx.autoApprove = true;
  }
  return null;
}

function toRelative(ctx: ToolContext, absolute: string): string {
  const relative = path.relative(ctx.root, absolute);
  return relative === "" ? "." : relative.split(path.sep).join("/");
}

function truncate(text: string, limit = MAX_TOOL_OUTPUT): string {
  if (text.length <= limit) {
    return text;
  }
  const omitted = text.length - limit;
  return `${text.slice(0, limit)}\n...[truncated ${omitted} characters]`;
}

function makePreview(
  filePath: string,
  kind: FilePreview["kind"],
  before: string,
  after: string,
  options?: { isNew?: boolean; isDeleted?: boolean }
): FilePreview | undefined {
  const result = computeUnifiedDiff(filePath, before, after, options);
  if (!result.diff) {
    return undefined;
  }
  const lines = result.diff.split("\n");
  const maxLines = 300;
  let diff = result.diff;
  if (lines.length > maxLines) {
    diff = [...lines.slice(0, maxLines), `... (${lines.length - maxLines} more diff lines truncated)`].join("\n");
  }
  return {
    path: filePath,
    kind,
    diff,
    additions: result.additions,
    deletions: result.deletions
  };
}

async function readTextFile(target: string): Promise<string | undefined> {
  try {
    const stat = await fsp.stat(target);
    if (!stat.isFile() || stat.size > 2_000_000) {
      return undefined;
    }
    const buffer = await fsp.readFile(target);
    if (buffer.includes(0)) {
      return undefined;
    }
    return buffer.toString("utf8");
  } catch {
    return undefined;
  }
}

function globToRegExp(glob: string): RegExp {
  const normalized = glob.replace(/\\/g, "/");
  let result = "";
  let index = 0;
  while (index < normalized.length) {
    const char = normalized[index];
    if (char === "*") {
      if (normalized[index + 1] === "*") {
        if (normalized[index + 2] === "/") {
          result += "(?:.*/)?";
          index += 3;
          continue;
        }
        result += ".*";
        index += 2;
        continue;
      }
      result += "[^/]*";
      index += 1;
      continue;
    }
    if (char === "?") {
      result += "[^/]";
      index += 1;
      continue;
    }
    if (char === "{") {
      const close = normalized.indexOf("}", index);
      if (close > index) {
        const options = normalized.slice(index + 1, close).split(",").map((part) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&"));
        result += `(?:${options.join("|")})`;
        index = close + 1;
        continue;
      }
    }
    result += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    index += 1;
  }
  return new RegExp(`(?:^|/)${result}$|^${result}$`, "i");
}

async function walk(
  dir: string,
  options: { recursive: boolean; maxDepth: number; skipIgnored: boolean },
  visit: (fullPath: string, entry: fs.Dirent, depth: number) => Promise<boolean | void> | boolean | void,
  depth = 0
): Promise<void> {
  if (depth > options.maxDepth) {
    return;
  }
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (options.skipIgnored && IGNORED_NAMES.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    const result = await visit(fullPath, entry, depth);
    if (result === false) {
      return;
    }
    if (entry.isDirectory() && options.recursive) {
      await walk(fullPath, options, visit, depth + 1);
    }
  }
}

async function readFileTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const target = resolvePath(ctx, String(args.path ?? ""), "read");
  const stat = await fsp.stat(target);
  if (stat.isDirectory()) {
    return { ok: false, content: `${toRelative(ctx, target)} is a directory. Use list_files instead.` };
  }
  let content = await fsp.readFile(target, "utf8");
  const rawStart = typeof args.start_line === "number" ? Math.max(1, Math.floor(args.start_line)) : 1;
  const rawEnd = typeof args.end_line === "number" ? Math.floor(args.end_line) : Number.MAX_SAFE_INTEGER;
  const allLines = content.split("\n");
  if (rawStart > 1 || rawEnd < allLines.length) {
    const selected = allLines.slice(rawStart - 1, rawEnd);
    content = selected.join("\n");
    return {
      ok: true,
      content: truncate(content),
      summary: `read ${toRelative(ctx, target)} lines ${rawStart}-${Math.min(rawEnd, allLines.length)}`
    };
  }
  return {
    ok: true,
    content: truncate(content),
    summary: `read ${toRelative(ctx, target)} (${allLines.length} lines)`
  };
}

async function writeFileTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const target = resolvePath(ctx, String(args.path ?? ""));
  const content = String(args.content ?? "");
  const relative = toRelative(ctx, target);
  let existed = false;
  let before = "";
  try {
    const stat = await fsp.stat(target);
    if (stat.isFile()) {
      existed = true;
      const existing = await readTextFile(target);
      before = existing ?? "";
    }
  } catch {
    existed = false;
  }
  const preview = makePreview(relative, existed ? "modify" : "create", before, content, { isNew: !existed });
  const detail = preview ? ` (+${preview.additions} -${preview.deletions})` : "";
  const denied = await confirmToolAction(ctx, `Write file: ${relative}${detail}`);
  if (denied) {
    return denied;
  }
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, content, "utf8");
  return {
    ok: true,
    content: `Wrote ${Buffer.byteLength(content, "utf8")} bytes to ${relative}`,
    summary: `wrote ${relative} (${Buffer.byteLength(content, "utf8")} bytes)`,
    preview
  };
}

async function editFileTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const target = resolvePath(ctx, String(args.path ?? ""));
  const oldString = String(args.old_string ?? "");
  const newString = String(args.new_string ?? "");
  const replaceAll = args.replace_all === true;
  if (!oldString) {
    return { ok: false, content: "old_string must not be empty" };
  }
  if (oldString === newString) {
    return { ok: false, content: "old_string and new_string are identical" };
  }
  const original = await fsp.readFile(target, "utf8");
  const occurrences = original.split(oldString).length - 1;
  if (occurrences === 0) {
    return { ok: false, content: `old_string was not found in ${toRelative(ctx, target)}` };
  }
  if (occurrences > 1 && !replaceAll) {
    return {
      ok: false,
      content: `old_string appears ${occurrences} times in ${toRelative(ctx, target)}. Provide more context or set replace_all to true.`
    };
  }
  const updated = replaceAll ? original.split(oldString).join(newString) : original.replace(oldString, () => newString);
  const replaced = replaceAll ? occurrences : 1;
  const relative = toRelative(ctx, target);
  const preview = makePreview(relative, "modify", original, updated);
  const detail = preview ? ` (+${preview.additions} -${preview.deletions})` : "";
  const denied = await confirmToolAction(ctx, `Edit file: ${relative}${detail}`);
  if (denied) {
    return denied;
  }
  await fsp.writeFile(target, updated, "utf8");
  return {
    ok: true,
    content: `Replaced ${replaced} occurrence(s) in ${relative}`,
    summary: `edited ${relative} (${replaced} replacement${replaced === 1 ? "" : "s"})`,
    preview
  };
}

async function deletePathTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const target = resolvePath(ctx, String(args.path ?? ""));
  if (target === ctx.root) {
    return { ok: false, content: "Refusing to delete the workspace root" };
  }
  const relative = toRelative(ctx, target);
  const stat = await fsp.lstat(target);
  let preview: FilePreview | undefined;
  let description: string;
  if (stat.isDirectory()) {
    const entries = await fsp.readdir(target);
    if (entries.length > 0 && args.recursive !== true) {
      return { ok: false, content: "Directory is not empty. Set recursive to true to delete it." };
    }
    description =
      args.recursive === true
        ? `Delete directory recursively: ${relative}`
        : `Delete directory: ${relative}`;
  } else {
    if (stat.isFile()) {
      const before = await readTextFile(target);
      if (before !== undefined) {
        preview = makePreview(relative, "delete", before, "", { isDeleted: true });
      }
    }
    description = `Delete file: ${relative}`;
  }
  const denied = await confirmToolAction(ctx, description);
  if (denied) {
    return denied;
  }
  if (stat.isDirectory()) {
    await fsp.rm(target, { recursive: true, force: false });
  } else {
    await fsp.rm(target);
  }
  return {
    ok: true,
    content: `Deleted ${relative}`,
    summary: `deleted ${relative}`,
    preview
  };
}

async function movePathTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const source = resolvePath(ctx, String(args.source ?? ""));
  const destination = resolvePath(ctx, String(args.destination ?? ""));
  await fsp.lstat(source);
  const sourceRelative = toRelative(ctx, source);
  const destinationRelative = toRelative(ctx, destination);
  const denied = await confirmToolAction(ctx, `Move: ${sourceRelative} -> ${destinationRelative}`);
  if (denied) {
    return denied;
  }
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  try {
    await fsp.rename(source, destination);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EXDEV") {
      throw error;
    }
    await fsp.cp(source, destination, { recursive: true });
    await fsp.rm(source, { recursive: true, force: true });
  }
  return {
    ok: true,
    content: `Moved ${sourceRelative} to ${destinationRelative}`,
    summary: `moved ${sourceRelative} -> ${destinationRelative}`
  };
}

async function createDirectoryTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const target = resolvePath(ctx, String(args.path ?? ""));
  await fsp.mkdir(target, { recursive: true });
  return {
    ok: true,
    content: `Created directory ${toRelative(ctx, target)}`,
    summary: `created directory ${toRelative(ctx, target)}`
  };
}

async function listFilesTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const base = resolvePath(ctx, typeof args.path === "string" ? args.path : ".", "read");
  const recursive = args.recursive === true;
  const maxDepth = typeof args.max_depth === "number" ? Math.max(1, Math.floor(args.max_depth)) : 4;
  const lines: string[] = [];
  const limit = 500;
  await walk(
    base,
    { recursive, maxDepth, skipIgnored: true },
    (fullPath, entry) => {
      const relative = toRelative(ctx, fullPath);
      lines.push(entry.isDirectory() ? `${relative}/` : relative);
      if (lines.length >= limit) {
        return false;
      }
      return undefined;
    }
  );
  const listing = lines.length > 0 ? lines.join("\n") : "(empty)";
  return {
    ok: true,
    content: truncate(listing),
    summary: `listed ${lines.length} entr${lines.length === 1 ? "y" : "ies"} in ${toRelative(ctx, base)}`
  };
}

async function findFilesTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const pattern = String(args.pattern ?? "").trim();
  if (!pattern) {
    return { ok: false, content: "pattern is required" };
  }
  const base = resolvePath(ctx, typeof args.path === "string" ? args.path : ".", "read");
  const regex = globToRegExp(pattern);
  const matches: string[] = [];
  const limit = 200;
  await walk(
    base,
    { recursive: true, maxDepth: 30, skipIgnored: true },
    (fullPath, entry) => {
      const relative = toRelative(ctx, fullPath);
      if (regex.test(relative) || regex.test(entry.name)) {
        matches.push(entry.isDirectory() ? `${relative}/` : relative);
        if (matches.length >= limit) {
          return false;
        }
      }
      return undefined;
    }
  );
  return {
    ok: true,
    content: truncate(matches.length > 0 ? matches.join("\n") : "No matching files found"),
    summary: `found ${matches.length} match${matches.length === 1 ? "" : "es"} for ${pattern}`
  };
}

async function searchFilesTool(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const pattern = String(args.pattern ?? "");
  if (!pattern) {
    return { ok: false, content: "pattern is required" };
  }
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, args.ignore_case === true ? "i" : "");
  } catch (error) {
    return { ok: false, content: `Invalid regular expression: ${(error as Error).message}` };
  }
  const base = resolvePath(ctx, typeof args.path === "string" ? args.path : ".", "read");
  const glob = typeof args.glob === "string" && args.glob.trim() ? globToRegExp(args.glob.trim()) : null;
  const matches: string[] = [];
  const limit = 200;
  const searchFile = async (fullPath: string): Promise<boolean> => {
    const relative = toRelative(ctx, fullPath);
    if (glob && !glob.test(relative) && !glob.test(path.basename(fullPath))) {
      return true;
    }
    let buffer: Buffer;
    try {
      const stat = await fsp.stat(fullPath);
      if (stat.size > 2_000_000) {
        return true;
      }
      buffer = await fsp.readFile(fullPath);
    } catch {
      return true;
    }
    if (buffer.includes(0)) {
      return true;
    }
    const lines = buffer.toString("utf8").split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      if (regex.test(lines[index])) {
        matches.push(`${relative}:${index + 1}: ${lines[index].trim().slice(0, 300)}`);
        if (matches.length >= limit) {
          return false;
        }
      }
    }
    return true;
  };
  const stat = await fsp.stat(base);
  if (stat.isFile()) {
    await searchFile(base);
  } else {
    await walk(
      base,
      { recursive: true, maxDepth: 30, skipIgnored: true },
      async (fullPath, entry) => {
        if (!entry.isFile()) {
          return undefined;
        }
        const proceed = await searchFile(fullPath);
        return proceed ? undefined : false;
      }
    );
  }
  return {
    ok: true,
    content: truncate(matches.length > 0 ? matches.join("\n") : "No matches found"),
    summary: `found ${matches.length} match${matches.length === 1 ? "" : "es"} for /${pattern}/`
  };
}

const DANGEROUS_PATTERNS: RegExp[] = [
  /rm\s+-rf\s+(\/|\/\*|~|\$HOME)(\s|$)/,
  /\bmkfs\b/,
  /\bdd\s+.*\bof=\/dev\//,
  /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
  /\bshutdown\b/,
  /\breboot\b/,
  /\bpoweroff\b/,
  /\bformat\s+[a-z]:/i,
  /\bdel\s+\/[sfq]\s+[a-z]:\\/i
];

function runCommand(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const command = String(args.command ?? "").trim();
  if (!command) {
    return Promise.resolve({ ok: false, content: "command is required" });
  }
  for (const pattern of DANGEROUS_PATTERNS) {
    if (pattern.test(command)) {
      return Promise.resolve({ ok: false, content: "Command blocked by safety policy" });
    }
  }
  const timeoutMs =
    typeof args.timeout_ms === "number" ? Math.min(600000, Math.max(1000, Math.floor(args.timeout_ms))) : 120000;
  return (async () => {
    const denied = await confirmToolAction(ctx, `Run command: ${command}`, "command rejected");
    if (denied) {
      return denied;
    }
    return await new Promise<ToolResult>((resolve) => {
      const child = spawn(command, {
        cwd: ctx.root,
        shell: true,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32"
      });
      let stdout = "";
      let stderr = "";
      let finished = false;
      let timedOut = false;
      const append = (current: string, chunk: Buffer): string => {
        const next = current + chunk.toString("utf8");
        return next.length > MAX_TOOL_OUTPUT * 2 ? next.slice(0, MAX_TOOL_OUTPUT * 2) : next;
      };
      child.stdout?.on("data", (chunk: Buffer) => {
        stdout = append(stdout, chunk);
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr = append(stderr, chunk);
      });
      const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
        if (finished) {
          return;
        }
        finished = true;
        clearTimeout(timer);
        const exitCode = code ?? (signal ? 1 : 0);
        const sections: string[] = [];
        if (timedOut) {
          sections.push(`Timed out after ${timeoutMs} ms`);
        }
        sections.push(`Exit code: ${exitCode}${signal ? ` (signal ${signal})` : ""}`);
        if (stdout.trim()) {
          sections.push(`--- stdout ---\n${stdout.trimEnd()}`);
        }
        if (stderr.trim()) {
          sections.push(`--- stderr ---\n${stderr.trimEnd()}`);
        }
        const ok = !timedOut && exitCode === 0;
        resolve({
          ok,
          content: truncate(sections.join("\n")),
          summary: timedOut ? "command timed out" : `exit code ${exitCode}`
        });
      };
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          if (child.pid && process.platform !== "win32") {
            process.kill(-child.pid, "SIGKILL");
          } else {
            child.kill("SIGKILL");
          }
        } catch {
          child.kill("SIGKILL");
        }
      }, timeoutMs);
      child.on("error", (error) => {
        if (finished) {
          return;
        }
        finished = true;
        clearTimeout(timer);
        resolve({ ok: false, content: `Failed to start command: ${error.message}`, summary: "failed to start" });
      });
      child.on("close", finish);
    });
  })();
}

function systemInfoTool(ctx: ToolContext): ToolResult {
  const info = gatherSystemInfo(ctx.root);
  return {
    ok: true,
    content: formatSystemInfo(info),
    summary: `${info.platform}, ${info.arch}, node ${info.nodeVersion}`
  };
}

function loadSkillTool(ctx: ToolContext, args: Record<string, unknown>): ToolResult {
  const name = String(args.name ?? "").trim();
  if (!name) {
    return { ok: false, content: "name is required" };
  }
  const skills = ctx.skills ?? [];
  const skill = findSkill(skills, name);
  if (!skill) {
    const available = skills.map((entry) => entry.name).join(", ") || "none";
    return { ok: false, content: `Skill not found: ${name}. Available skills: ${available}` };
  }
  const raw = readSkillContent(skill);
  const content = [
    `Skill: ${skill.name}`,
    `Description: ${skill.description}`,
    `Base directory: ${skill.directory}`,
    `File: ${skill.filePath}`,
    "",
    raw
  ].join("\n");
  return {
    ok: true,
    content: truncate(content),
    summary: `loaded skill ${skill.name}`
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export async function executeTool(name: string, rawArguments: string, ctx: ToolContext): Promise<ToolResult> {
  let parsed: Record<string, unknown>;
  try {
    parsed = asRecord(rawArguments ? JSON.parse(rawArguments) : {});
  } catch {
    return { ok: false, content: `Invalid JSON arguments for tool ${name}` };
  }
  try {
    switch (name) {
      case "read_file":
        return await readFileTool(ctx, parsed);
      case "write_file":
        return await writeFileTool(ctx, parsed);
      case "edit_file":
        return await editFileTool(ctx, parsed);
      case "delete_path":
        return await deletePathTool(ctx, parsed);
      case "move_path":
        return await movePathTool(ctx, parsed);
      case "create_directory":
        return await createDirectoryTool(ctx, parsed);
      case "list_files":
        return await listFilesTool(ctx, parsed);
      case "find_files":
        return await findFilesTool(ctx, parsed);
      case "search_files":
        return await searchFilesTool(ctx, parsed);
      case "load_skill":
        return loadSkillTool(ctx, parsed);
      case "run_command":
        return await runCommand(ctx, parsed);
      case "system_info":
        return systemInfoTool(ctx);
      default:
        return { ok: false, content: `Unknown tool: ${name}` };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, content: `Tool ${name} failed: ${message}` };
  }
}

export function summarizeToolArguments(name: string, rawArguments: string): string {
  let args: Record<string, unknown> = {};
  try {
    args = asRecord(rawArguments ? JSON.parse(rawArguments) : {});
  } catch {
    return "";
  }
  switch (name) {
    case "read_file": {
      const range =
        typeof args.start_line === "number" || typeof args.end_line === "number"
          ? ` lines ${args.start_line ?? 1}-${args.end_line ?? "end"}`
          : "";
      return `${String(args.path ?? "")}${range}`;
    }
    case "write_file":
      return String(args.path ?? "");
    case "edit_file":
      return String(args.path ?? "");
    case "delete_path":
      return String(args.path ?? "");
    case "move_path":
      return `${String(args.source ?? "")} -> ${String(args.destination ?? "")}`;
    case "create_directory":
      return String(args.path ?? "");
    case "list_files": {
      const recursive = args.recursive === true ? " recursive" : "";
      return `${String(args.path ?? ".")}${recursive}`;
    }
    case "find_files":
      return `${String(args.pattern ?? "")}${args.path ? ` in ${String(args.path)}` : ""}`;
    case "search_files":
      return `/${String(args.pattern ?? "")}/${args.glob ? ` (${String(args.glob)})` : ""}`;
    case "load_skill":
      return String(args.name ?? "");
    case "run_command":
      return String(args.command ?? "");
    case "system_info":
      return "";
    default:
      return "";
  }
}

export function describeToolProgress(name: string, rawArguments: string): string {
  let args: Record<string, unknown> = {};
  try {
    args = asRecord(rawArguments ? JSON.parse(rawArguments) : {});
  } catch {
    args = {};
  }
  const pathArg = typeof args.path === "string" && args.path ? args.path : "file";
  switch (name) {
    case "write_file":
      return `Writing ${pathArg}...`;
    case "edit_file":
      return `Editing ${pathArg}...`;
    case "read_file":
      return `Reading ${pathArg}...`;
    case "delete_path":
      return `Deleting ${pathArg}...`;
    case "move_path":
      return `Moving ${String(args.source ?? "path")}...`;
    case "create_directory":
      return `Creating directory ${pathArg}...`;
    case "list_files":
      return `Listing ${String(args.path ?? ".")}...`;
    case "find_files":
      return `Finding ${String(args.pattern ?? "files")}...`;
    case "search_files":
      return `Searching ${String(args.pattern ?? "")}...`;
    case "load_skill":
      return `Loading skill ${String(args.name ?? "")}...`;
    case "run_command": {
      const command = String(args.command ?? "").trim();
      const short = command.length > 42 ? `${command.slice(0, 39)}...` : command;
      return `Running ${short || "command"}...`;
    }
    case "system_info":
      return "Inspecting system...";
    default:
      return `Running ${name}...`;
  }
}
