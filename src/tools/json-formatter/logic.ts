export interface FormatOptions {
  indent: 0 | 2 | 4;
  sortKeys: boolean;
}

export type FormatResult =
  | {
      ok: true;
      data: string;
      stats: { inputBytes: number; outputBytes: number; keyCount: number; lineCount: number };
    }
  | { ok: false; error: string; line?: number; column?: number };

export const SAMPLE_JSON = JSON.stringify(
  {
    project: "pravinbuilds.dev",
    clientSideOnly: true,
    metrics: { toolsShipped: 1, target: 100 },
    tags: ["astro", "react", "privacy"],
  },
  null,
  0,
);

function deepSortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(deepSortKeys);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = deepSortKeys((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

function countKeys(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + countKeys(item), 0);
  if (value !== null && typeof value === "object") {
    const entries = Object.values(value as Record<string, unknown>);
    return entries.length + entries.reduce<number>((sum, v) => sum + countKeys(v), 0);
  }
  return 0;
}

function positionToLineCol(input: string, pos: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(pos, input.length));
  const before = input.slice(0, clamped);
  const lines = before.split("\n");
  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}

function isWhitespace(ch: number): boolean {
  return ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d;
}

function isHexDigit(ch: number): boolean {
  return (ch >= 0x30 && ch <= 0x39) || (ch >= 0x41 && ch <= 0x46) || (ch >= 0x61 && ch <= 0x66);
}

function scanJsonString(
  input: string,
  start: number,
): { ok: true; next: number } | { ok: false; errorPos: number } {
  let pos = start + 1;
  while (pos < input.length) {
    const ch = input.charCodeAt(pos);
    if (ch === 0x22) return { ok: true, next: pos + 1 };
    if (ch < 0x20) return { ok: false, errorPos: pos };
    if (ch === 0x5c) {
      pos++;
      if (pos >= input.length) return { ok: false, errorPos: pos };
      const esc = input.charCodeAt(pos);
      if (
        esc === 0x22 ||
        esc === 0x5c ||
        esc === 0x2f ||
        esc === 0x62 ||
        esc === 0x66 ||
        esc === 0x6e ||
        esc === 0x72 ||
        esc === 0x74
      ) {
        pos++;
      } else if (esc === 0x75) {
        if (pos + 4 >= input.length) return { ok: false, errorPos: pos };
        for (let i = 1; i <= 4; i++) {
          if (!isHexDigit(input.charCodeAt(pos + i))) return { ok: false, errorPos: pos + i };
        }
        pos += 5;
      } else {
        return { ok: false, errorPos: pos };
      }
    } else {
      pos++;
    }
  }
  return { ok: false, errorPos: input.length };
}

function scanJsonNumber(
  input: string,
  start: number,
): { ok: true; next: number } | { ok: false; errorPos: number } {
  let pos = start;
  if (input.charCodeAt(pos) === 0x2d) pos++;
  if (pos >= input.length) return { ok: false, errorPos: pos };

  const first = input.charCodeAt(pos);
  if (first === 0x30) {
    pos++;
  } else if (first >= 0x31 && first <= 0x39) {
    pos++;
    while (pos < input.length && input.charCodeAt(pos) >= 0x30 && input.charCodeAt(pos) <= 0x39) {
      pos++;
    }
  } else {
    return { ok: false, errorPos: pos };
  }

  if (pos < input.length && input.charCodeAt(pos) === 0x2e) {
    pos++;
    if (pos >= input.length || input.charCodeAt(pos) < 0x30 || input.charCodeAt(pos) > 0x39) {
      return { ok: false, errorPos: pos };
    }
    while (pos < input.length && input.charCodeAt(pos) >= 0x30 && input.charCodeAt(pos) <= 0x39) {
      pos++;
    }
  }

  if (pos < input.length && (input.charCodeAt(pos) === 0x65 || input.charCodeAt(pos) === 0x45)) {
    pos++;
    if (pos < input.length && (input.charCodeAt(pos) === 0x2b || input.charCodeAt(pos) === 0x2d)) {
      pos++;
    }
    if (pos >= input.length || input.charCodeAt(pos) < 0x30 || input.charCodeAt(pos) > 0x39) {
      return { ok: false, errorPos: pos };
    }
    while (pos < input.length && input.charCodeAt(pos) >= 0x30 && input.charCodeAt(pos) <= 0x39) {
      pos++;
    }
  }

  return { ok: true, next: pos };
}

function findJsonErrorOffset(input: string): number {
  const containers: Array<"obj" | "arr"> = [];
  let mode: "expect_value" | "expect_key" | "after_value" = "expect_value";
  let pos = 0;

  const skipWs = () => {
    while (pos < input.length && isWhitespace(input.charCodeAt(pos))) pos++;
  };

  while (true) {
    skipWs();
    if (mode === "expect_value") {
      if (pos >= input.length) return pos;
      const ch = input.charCodeAt(pos);
      if (ch === 0x7b) {
        pos++;
        skipWs();
        if (pos < input.length && input.charCodeAt(pos) === 0x7d) {
          pos++;
          mode = "after_value";
        } else {
          containers.push("obj");
          mode = "expect_key";
        }
      } else if (ch === 0x5b) {
        pos++;
        skipWs();
        if (pos < input.length && input.charCodeAt(pos) === 0x5d) {
          pos++;
          mode = "after_value";
        } else {
          containers.push("arr");
          mode = "expect_value";
        }
      } else if (ch === 0x22) {
        const res = scanJsonString(input, pos);
        if (!res.ok) return res.errorPos;
        pos = res.next;
        mode = "after_value";
      } else if (input.startsWith("true", pos)) {
        pos += 4;
        mode = "after_value";
      } else if (input.startsWith("false", pos)) {
        pos += 5;
        mode = "after_value";
      } else if (input.startsWith("null", pos)) {
        pos += 4;
        mode = "after_value";
      } else if (ch === 0x2d || (ch >= 0x30 && ch <= 0x39)) {
        const res = scanJsonNumber(input, pos);
        if (!res.ok) return res.errorPos;
        pos = res.next;
        mode = "after_value";
      } else {
        return pos;
      }
    } else if (mode === "expect_key") {
      if (pos >= input.length || input.charCodeAt(pos) !== 0x22) return pos;
      const str = scanJsonString(input, pos);
      if (!str.ok) return str.errorPos;
      pos = str.next;
      skipWs();
      if (pos >= input.length || input.charCodeAt(pos) !== 0x3a) return pos;
      pos++;
      mode = "expect_value";
    } else {
      if (containers.length === 0) return pos;
      if (pos >= input.length) return pos;
      const top = containers[containers.length - 1];
      const ch = input.charCodeAt(pos);
      if (top === "obj") {
        if (ch === 0x7d) {
          containers.pop();
          pos++;
        } else if (ch === 0x2c) {
          pos++;
          mode = "expect_key";
        } else {
          return pos;
        }
      } else {
        if (ch === 0x5d) {
          containers.pop();
          pos++;
        } else if (ch === 0x2c) {
          pos++;
          mode = "expect_value";
        } else {
          return pos;
        }
      }
    }
  }
}

function extractErrorLocation(input: string, message: string): { line: number; column: number } {
  const lineColMatch = /\bline\s+(\d+)\s+column\s+(\d+)\b/i.exec(message);
  if (lineColMatch) {
    return {
      line: Number(lineColMatch[1]),
      column: Number(lineColMatch[2]),
    };
  }

  const posMatch = /\bposition\s+(\d+)\b/i.exec(message);
  if (posMatch) {
    return positionToLineCol(input, Number(posMatch[1]));
  }

  return positionToLineCol(input, findJsonErrorOffset(input));
}

export function formatJson(
  input: string,
  options: FormatOptions = { indent: 2, sortKeys: false },
): FormatResult {
  if (!input.trim()) {
    return { ok: false, error: "Input is empty. Paste JSON or click Load Example." };
  }

  try {
    const parsed = JSON.parse(input);
    const normalized = options.sortKeys ? deepSortKeys(parsed) : parsed;
    const output =
      options.indent === 0
        ? JSON.stringify(normalized)
        : JSON.stringify(normalized, null, options.indent);

    const encoder = new TextEncoder();
    return {
      ok: true,
      data: output,
      stats: {
        inputBytes: encoder.encode(input).length,
        outputBytes: encoder.encode(output).length,
        keyCount: countKeys(parsed),
        lineCount: output.split("\n").length,
      },
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "Invalid JSON syntax.";
    const loc = extractErrorLocation(input, rawMsg);

    return {
      ok: false,
      error: `Line ${loc.line}, Col ${loc.column}: ${rawMsg}`,
      ...loc,
    };
  }
}
