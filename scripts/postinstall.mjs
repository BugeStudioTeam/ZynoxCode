import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wrapper = path.join(packageRoot, "bin", "zynoxcode");

if (process.env.npm_config_global === "true" || !fs.existsSync(wrapper)) {
  process.exit(0);
}

const home = os.homedir();
const pathDirs = [...new Set((process.env.PATH ?? "").split(path.delimiter).map((entry) => entry.trim()).filter(Boolean))];

function isWritableDir(dir) {
  try {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      return false;
    }
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function normalize(dir) {
  return path.resolve(dir);
}

function chooseUnixDir() {
  const preferred = [
    path.join(home, ".local", "bin"),
    path.join(home, ".npm-global", "bin"),
    path.join(home, "bin")
  ];
  for (const candidate of preferred) {
    if (pathDirs.some((entry) => normalize(entry) === normalize(candidate)) && isWritableDir(candidate)) {
      return candidate;
    }
  }
  for (const entry of pathDirs) {
    const resolved = normalize(entry);
    if ((resolved === normalize(home) || resolved.startsWith(`${normalize(home)}${path.sep}`)) && isWritableDir(resolved)) {
      return resolved;
    }
  }
  for (const entry of pathDirs) {
    if (isWritableDir(entry)) {
      return normalize(entry);
    }
  }
  const local = path.join(home, ".local", "bin");
  try {
    fs.mkdirSync(local, { recursive: true });
    if (isWritableDir(local)) {
      return local;
    }
  } catch {
    return null;
  }
  return null;
}

function shellQuote(value) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function writeLauncher(target, content) {
  const temp = `${target}.tmp-${process.pid}`;
  fs.writeFileSync(temp, content, { encoding: "utf8", mode: 0o755 });
  fs.chmodSync(temp, 0o755);
  fs.renameSync(temp, target);
}

function installPosix() {
  const dir = chooseUnixDir();
  if (!dir) {
    console.warn("[zynoxcode] Could not find a writable PATH directory for the launcher.");
    return;
  }
  const content = `#!/bin/sh\nexec /bin/sh ${shellQuote(wrapper)} "$@"\n`;
  for (const name of ["zynoxcode", "zx"]) {
    writeLauncher(path.join(dir, name), content);
  }
  const onPath = pathDirs.some((entry) => normalize(entry) === normalize(dir));
  if (onPath) {
    console.log(`[zynoxcode] Installed command launcher at ${path.join(dir, "zynoxcode")}`);
  } else {
    console.log(`[zynoxcode] Installed command launcher at ${path.join(dir, "zynoxcode")}`);
    console.log(`[zynoxcode] Add ${dir} to PATH to run zynoxcode directly.`);
  }
}

function installWindows() {
  const candidates = [
    process.env.APPDATA ? path.join(process.env.APPDATA, "npm") : "",
    path.join(home, "AppData", "Roaming", "npm"),
    ...pathDirs
  ].filter(Boolean);
  let dir = null;
  for (const candidate of candidates) {
    if (isWritableDir(candidate)) {
      dir = normalize(candidate);
      break;
    }
  }
  if (!dir) {
    return;
  }
  const cli = path.join(packageRoot, "dist", "cli.js");
  const content = `@echo off\r\nnode "${cli}" %*\r\n`;
  for (const name of ["zynoxcode", "zx"]) {
    fs.writeFileSync(path.join(dir, `${name}.cmd`), content, "utf8");
  }
  console.log(`[zynoxcode] Installed command launcher at ${path.join(dir, "zynoxcode.cmd")}`);
}

try {
  if (process.platform === "win32") {
    installWindows();
  } else {
    installPosix();
  }
} catch (error) {
  console.warn(`[zynoxcode] Could not install command launcher: ${error instanceof Error ? error.message : String(error)}`);
}
