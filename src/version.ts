import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function readJson(filePath: string): Record<string, unknown> | null {
  try {
    if (!fs.existsSync(filePath)) {
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function findPackageRoot(): string | null {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    const pkg = readJson(path.join(dir, "package.json"));
    if (pkg && pkg.name === "zynoxcode") {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return null;
}

function versionFromLock(root: string): string | null {
  const lock = readJson(path.join(root, "package-lock.json"));
  if (!lock) {
    return null;
  }
  if (typeof lock.name === "string" && lock.name !== "zynoxcode") {
    return null;
  }
  const packages = lock.packages;
  if (packages && typeof packages === "object" && !Array.isArray(packages)) {
    const rootEntry = (packages as Record<string, unknown>)[""];
    if (rootEntry && typeof rootEntry === "object") {
      const entry = rootEntry as Record<string, unknown>;
      if (typeof entry.name === "string" && entry.name !== "zynoxcode") {
        return null;
      }
      if (typeof entry.version === "string" && entry.version.trim()) {
        return entry.version.trim();
      }
    }
  }
  if (typeof lock.version === "string" && lock.version.trim()) {
    return lock.version.trim();
  }
  return null;
}

function versionFromPackageJson(root: string): string | null {
  const pkg = readJson(path.join(root, "package.json"));
  if (!pkg || pkg.name !== "zynoxcode") {
    return null;
  }
  if (typeof pkg.version === "string" && pkg.version.trim()) {
    return pkg.version.trim();
  }
  return null;
}

export function getAppVersion(): string {
  const root = findPackageRoot();
  if (root) {
    const lockVersion = versionFromLock(root);
    if (lockVersion) {
      return lockVersion;
    }
    const packageVersion = versionFromPackageJson(root);
    if (packageVersion) {
      return packageVersion;
    }
  }
  return "0.0.0";
}
