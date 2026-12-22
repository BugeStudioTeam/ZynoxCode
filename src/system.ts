import os from "node:os";
import fs from "node:fs";
import { execSync } from "node:child_process";

export interface SystemSnapshot {
  platform: string;
  release: string;
  arch: string;
  hostname: string;
  cpuModel: string;
  cpuCount: number;
  totalMemory: string;
  freeMemory: string;
  shell: string;
  nodeVersion: string;
  cwd: string;
  gitBranch: string;
  date: string;
}

function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function detectShell(): string {
  const shell = process.env.SHELL;
  if (shell) {
    return shell;
  }
  return process.platform === "win32" ? process.env.COMSPEC ?? "cmd.exe" : "/bin/sh";
}

function detectGitBranch(cwd: string): string {
  try {
    const branch = execSync("git rev-parse --abbrev-ref HEAD", {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000
    })
      .toString()
      .trim();
    return branch || "unknown";
  } catch {
    return "none";
  }
}

export function gatherSystemInfo(cwd: string): SystemSnapshot {
  const cpus = os.cpus();
  return {
    platform: `${os.platform()} ${os.version()}`,
    release: os.release(),
    arch: os.arch(),
    hostname: os.hostname(),
    cpuModel: cpus.length > 0 ? cpus[0].model.trim() : "unknown",
    cpuCount: cpus.length,
    totalMemory: formatBytes(os.totalmem()),
    freeMemory: formatBytes(os.freemem()),
    shell: detectShell(),
    nodeVersion: process.version,
    cwd,
    gitBranch: fs.existsSync(cwd) ? detectGitBranch(cwd) : "none",
    date: new Date().toISOString()
  };
}

export function formatSystemInfo(info: SystemSnapshot): string {
  return [
    `Platform     ${info.platform}`,
    `Kernel       ${info.release}`,
    `Architecture ${info.arch}`,
    `Hostname     ${info.hostname}`,
    `CPU          ${info.cpuModel} (${info.cpuCount} cores)`,
    `Memory       ${info.freeMemory} free of ${info.totalMemory}`,
    `Shell        ${info.shell}`,
    `Node         ${info.nodeVersion}`,
    `Workspace    ${info.cwd}`,
    `Git branch   ${info.gitBranch}`,
    `Time (UTC)   ${info.date}`
  ].join("\n");
}
