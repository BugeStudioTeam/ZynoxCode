import fs from "node:fs";
import os from "node:os";
import path from "node:path";
export function skillSearchRoots(workspace) {
    const home = os.homedir();
    return [
        path.join(workspace, ".zynoxcode", "skills"),
        path.join(workspace, ".agents", "skills"),
        path.join(home, ".zynoxcode", "skills"),
        path.join(home, ".agents", "skills"),
        path.join(home, ".config", "zynoxcode", "skills")
    ];
}
function stripQuotes(value) {
    const trimmed = value.trim();
    if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
        return trimmed.slice(1, -1);
    }
    return trimmed;
}
function parseSkillMarkdown(raw, fallbackName) {
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    let name = fallbackName;
    let description = "";
    let bodyStart = 0;
    if (lines.length > 0 && lines[0].trim() === "---") {
        let end = -1;
        for (let index = 1; index < lines.length; index += 1) {
            if (lines[index].trim() === "---") {
                end = index;
                break;
            }
        }
        if (end > 0) {
            bodyStart = end + 1;
            const frontmatter = lines.slice(1, end);
            let index = 0;
            while (index < frontmatter.length) {
                const line = frontmatter[index];
                const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
                if (!match) {
                    index += 1;
                    continue;
                }
                const key = match[1].toLowerCase();
                let value = match[2].trim();
                index += 1;
                if (value === ">" || value === "|" || value === ">-" || value === "|-" || value === "") {
                    const continuation = [];
                    while (index < frontmatter.length && (frontmatter[index].trim() === "" || /^\s+/.test(frontmatter[index]))) {
                        continuation.push(frontmatter[index].trim());
                        index += 1;
                    }
                    if (value.startsWith("|")) {
                        value = continuation.join("\n").trim();
                    }
                    else {
                        value = continuation
                            .filter((entry, entryIndex) => !(entry === "" && entryIndex === continuation.length - 1))
                            .join(" ")
                            .replace(/\s+/g, " ")
                            .trim();
                    }
                }
                value = stripQuotes(value);
                if (key === "name" && value) {
                    name = value;
                }
                else if (key === "description" && value) {
                    description = value;
                }
            }
        }
    }
    if (!description) {
        for (let index = bodyStart; index < lines.length; index += 1) {
            const line = lines[index].trim();
            if (!line || line.startsWith("#") || line.startsWith("```")) {
                continue;
            }
            description = line.slice(0, 300);
            break;
        }
    }
    return { name: name.trim() || fallbackName, description: description.trim() };
}
export function discoverSkills(workspace) {
    const found = new Map();
    for (const root of skillSearchRoots(workspace)) {
        let entries;
        try {
            if (!fs.existsSync(root)) {
                continue;
            }
            entries = fs.readdirSync(root, { withFileTypes: true });
        }
        catch {
            continue;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            let filePath = "";
            let directory = "";
            if (entry.isDirectory()) {
                const candidate = path.join(root, entry.name, "SKILL.md");
                try {
                    if (fs.existsSync(candidate)) {
                        filePath = candidate;
                        directory = path.join(root, entry.name);
                    }
                }
                catch {
                    continue;
                }
            }
            else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
                filePath = path.join(root, entry.name);
                directory = root;
            }
            if (!filePath) {
                continue;
            }
            let raw = "";
            try {
                raw = fs.readFileSync(filePath, "utf8");
            }
            catch {
                continue;
            }
            const fallbackName = (entry.isDirectory() ? entry.name : path.basename(entry.name, path.extname(entry.name))) || "skill";
            const parsed = parseSkillMarkdown(raw, fallbackName);
            const name = parsed.name || fallbackName;
            const key = name.toLowerCase();
            if (!name || found.has(key)) {
                continue;
            }
            found.set(key, {
                name,
                description: parsed.description || "No description provided.",
                filePath,
                directory,
                source: root
            });
        }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export function findSkill(skills, query) {
    const target = query.trim().toLowerCase();
    if (!target) {
        return undefined;
    }
    const exact = skills.find((skill) => skill.name.toLowerCase() === target);
    if (exact) {
        return exact;
    }
    return skills.find((skill) => skill.name.toLowerCase().includes(target));
}
export function readSkillContent(skill) {
    try {
        return fs.readFileSync(skill.filePath, "utf8");
    }
    catch (error) {
        return `Failed to read skill ${skill.name}: ${error instanceof Error ? error.message : String(error)}`;
    }
}
export function formatSkillDirectories(workspace) {
    return skillSearchRoots(workspace);
}
