function splitLines(text) {
    const normalized = text.replace(/\r\n/g, "\n");
    if (normalized === "") {
        return [];
    }
    const parts = normalized.split("\n");
    if (parts.length > 0 && parts[parts.length - 1] === "") {
        parts.pop();
    }
    return parts;
}
function fallbackOps(a, b) {
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
        prefix += 1;
    }
    let suffix = 0;
    while (suffix < a.length - prefix &&
        suffix < b.length - prefix &&
        a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) {
        suffix += 1;
    }
    const ops = [];
    for (let index = 0; index < prefix; index += 1) {
        ops.push({ type: "equal", line: a[index] });
    }
    for (let index = prefix; index < a.length - suffix; index += 1) {
        ops.push({ type: "delete", line: a[index] });
    }
    for (let index = prefix; index < b.length - suffix; index += 1) {
        ops.push({ type: "insert", line: b[index] });
    }
    for (let index = a.length - suffix; index < a.length; index += 1) {
        ops.push({ type: "equal", line: a[index] });
    }
    return ops;
}
function myersOps(a, b, maxD) {
    const n = a.length;
    const m = b.length;
    const max = n + m;
    const offset = max + 1;
    const v = new Int32Array(2 * max + 3);
    const trace = [];
    let finalD = -1;
    outer: for (let d = 0; d <= Math.min(max, maxD); d += 1) {
        trace.push(v.slice());
        for (let k = -d; k <= d; k += 2) {
            let x;
            if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
                x = v[offset + k + 1];
            }
            else {
                x = v[offset + k - 1] + 1;
            }
            let y = x - k;
            while (x < n && y < m && a[x] === b[y]) {
                x += 1;
                y += 1;
            }
            v[offset + k] = x;
            if (x >= n && y >= m) {
                finalD = d;
                break outer;
            }
        }
    }
    if (finalD < 0) {
        return null;
    }
    const ops = [];
    let x = n;
    let y = m;
    for (let d = finalD; d > 0; d -= 1) {
        const vPrev = trace[d];
        const k = x - y;
        let prevK;
        if (k === -d || (k !== d && vPrev[offset + k - 1] < vPrev[offset + k + 1])) {
            prevK = k + 1;
        }
        else {
            prevK = k - 1;
        }
        const prevX = vPrev[offset + prevK];
        const prevY = prevX - prevK;
        while (x > prevX && y > prevY) {
            ops.push({ type: "equal", line: a[x - 1] });
            x -= 1;
            y -= 1;
        }
        if (x === prevX) {
            ops.push({ type: "insert", line: b[y - 1] });
            y -= 1;
        }
        else {
            ops.push({ type: "delete", line: a[x - 1] });
            x -= 1;
        }
    }
    while (x > 0 && y > 0) {
        ops.push({ type: "equal", line: a[x - 1] });
        x -= 1;
        y -= 1;
    }
    while (x > 0) {
        ops.push({ type: "delete", line: a[x - 1] });
        x -= 1;
    }
    while (y > 0) {
        ops.push({ type: "insert", line: b[y - 1] });
        y -= 1;
    }
    ops.reverse();
    return ops;
}
export function computeUnifiedDiff(filePath, before, after, options) {
    const a = splitLines(before);
    const b = splitLines(after);
    const ops = a.length + b.length > 2500 ? fallbackOps(a, b) : myersOps(a, b, 500) ?? fallbackOps(a, b);
    let additions = 0;
    let deletions = 0;
    for (const op of ops) {
        if (op.type === "insert") {
            additions += 1;
        }
        else if (op.type === "delete") {
            deletions += 1;
        }
    }
    if (additions === 0 && deletions === 0) {
        return { diff: "", additions: 0, deletions: 0 };
    }
    const oldBefore = new Array(ops.length + 1).fill(0);
    const newBefore = new Array(ops.length + 1).fill(0);
    for (let index = 0; index < ops.length; index += 1) {
        const op = ops[index];
        oldBefore[index + 1] = oldBefore[index] + (op.type === "equal" || op.type === "delete" ? 1 : 0);
        newBefore[index + 1] = newBefore[index] + (op.type === "equal" || op.type === "insert" ? 1 : 0);
    }
    const changes = [];
    for (let index = 0; index < ops.length; index += 1) {
        if (ops[index].type !== "equal") {
            changes.push(index);
        }
    }
    const context = 3;
    const hunks = [];
    for (const index of changes) {
        const start = Math.max(0, index - context);
        const end = Math.min(ops.length - 1, index + context);
        const last = hunks[hunks.length - 1];
        if (last && start <= last.end + 1) {
            last.end = Math.max(last.end, end);
        }
        else {
            hunks.push({ start, end });
        }
    }
    const out = [
        `--- ${options?.isNew ? "/dev/null" : `a/${filePath}`}`,
        `+++ ${options?.isDeleted ? "/dev/null" : `b/${filePath}`}`
    ];
    for (const hunk of hunks) {
        let oldCount = 0;
        let newCount = 0;
        for (let index = hunk.start; index <= hunk.end; index += 1) {
            const op = ops[index];
            if (op.type === "equal") {
                oldCount += 1;
                newCount += 1;
            }
            else if (op.type === "delete") {
                oldCount += 1;
            }
            else {
                newCount += 1;
            }
        }
        const oldStart = oldCount === 0 ? oldBefore[hunk.start] : oldBefore[hunk.start] + 1;
        const newStart = newCount === 0 ? newBefore[hunk.start] : newBefore[hunk.start] + 1;
        out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
        for (let index = hunk.start; index <= hunk.end; index += 1) {
            const op = ops[index];
            const prefix = op.type === "equal" ? " " : op.type === "insert" ? "+" : "-";
            out.push(`${prefix}${op.line}`);
        }
    }
    return { diff: out.join("\n"), additions, deletions };
}
