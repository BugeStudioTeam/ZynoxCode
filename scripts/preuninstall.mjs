import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (process.env.npm_config_global === "true") {
  process.exit(0);
}

const home = os.homedir();
const pathDirs = [...new Set((process.env.PATH ?? "").split(path.delimiter).map((entry) => entry.trim()).filter(Boolean))];
const candidates = [
  path.join(home, ".local", "bin"),
  path.join(home, ".npm-global", "bin"),
  path.join(home, "bin"),
  ...pathDirs
];

function removeIfOwned(filePath) {
  try {
    if (!fs.existsSync(filePath) || fs.lstatSync(filePath).isSymbolicLink()) {
      return;
    }
    const content = fs.readFileSync(filePath, "utf8");
    if (content.includes(packageRoot) || content.includes(path.join(packageRoot, "bin", "zynoxcode"))) {
      fs.rmSync(filePath, { force: true });
    }
  } catch {
    return;
  }
}

for (const dir of new Set(candidates.map((entry) => path.resolve(entry)))) {
  for (const name of ["zynoxcode", "zx"]) {
    removeIfOwned(path.join(dir, name));
    removeIfOwned(path.join(dir, `${name}.cmd`));
  }
}
