/**
 * Pure RFC 9457 Problem Details builder and validator.
 * No React, DOM, or network imports so the same code runs in tests and the tab.
 */

export type IssueLevel = "error" | "warning" | "info";

export interface ProblemIssue {
  level: IssueLevel;
  code: string;
  message: string;
}

export type ExtensionKind = "string" | "number" | "boolean" | "object" | "array";

export interface ExtensionInput {
  /** UI-only stable key. Never serialized into the problem body. */
  id?: string;
  name: string;
  kind: ExtensionKind;
  value: string;
}

export interface ValidationErrorInput {
  /** UI-only stable key. Never serialized into the problem body. */
  id?: string;
  detail: string;
  pointer: string;
  parameter: string;
}

export interface ProblemInput {
  type: string;
  title: string;
  status: string;
  detail: string;
  instance: string;
  extensions: ExtensionInput[];
  errorsEnabled: boolean;
  errors: ValidationErrorInput[];
}

export interface ProblemBuild {
  ok: boolean;
  problem: Record<string, unknown> | null;
  body: string;
  compactBody: string;
  contentType: string;
  headers: { name: string; value: string }[];
  issues: ProblemIssue[];
  notes: string[];
  httpResponse: string;
  summary: string;
}

export const RESERVED_MEMBERS = ["type", "title", "status", "detail", "instance"] as const;

const RESERVED_SET = new Set<string>(RESERVED_MEMBERS);

const STATUS_PHRASES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  411: "Length Required",
  412: "Precondition Failed",
  413: "Content Too Large",
  414: "URI Too Long",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  417: "Expectation Failed",
  418: "I'm a Teapot",
  421: "Misdirected Request",
  422: "Unprocessable Content",
  423: "Locked",
  424: "Failed Dependency",
  425: "Too Early",
  426: "Upgrade Required",
  428: "Precondition Required",
  429: "Too Many Requests",
  431: "Request Header Fields Too Large",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  505: "HTTP Version Not Supported",
  507: "Insufficient Storage",
  508: "Loop Detected",
  510: "Not Extended",
  511: "Network Authentication Required",
};

const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const STATUS_RE = /^\d{3}$/;
const EXTENSION_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{2,}$/;
const NUMBER_RE = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export function reasonPhrase(status: number | null): string {
  if (status === null) return "Error";
  return STATUS_PHRASES[status] ?? "Error";
}

export function emptyProblemInput(): ProblemInput {
  return {
    type: "",
    title: "",
    status: "",
    detail: "",
    instance: "",
    extensions: [],
    errorsEnabled: false,
    errors: [],
  };
}

function hasWhitespace(value: string): boolean {
  return /\s/.test(value);
}

function parseExtensionValue(extension: ExtensionInput): { value: unknown; error: string | null } {
  const raw = extension.value;
  switch (extension.kind) {
    case "string":
      return { value: raw, error: null };
    case "number": {
      const trimmed = raw.trim();
      if (!NUMBER_RE.test(trimmed)) {
        return { value: null, error: `"${extension.name}" must be a JSON number, not "${raw}".` };
      }
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) {
        return { value: null, error: `"${extension.name}" is not a finite JSON number.` };
      }
      return { value: parsed, error: null };
    }
    case "boolean": {
      const trimmed = raw.trim().toLowerCase();
      if (trimmed === "true") return { value: true, error: null };
      if (trimmed === "false") return { value: false, error: null };
      return {
        value: null,
        error: `"${extension.name}" must be true or false, not "${raw}".`,
      };
    }
    case "object":
    case "array": {
      const trimmed = raw.trim();
      if (!trimmed) {
        return {
          value: extension.kind === "array" ? [] : {},
          error: null,
        };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return {
          value: null,
          error: `"${extension.name}" is not valid JSON.`,
        };
      }
      if (extension.kind === "array" && !Array.isArray(parsed)) {
        return {
          value: null,
          error: `"${extension.name}" is set to an array but the JSON is not one.`,
        };
      }
      if (
        extension.kind === "object" &&
        (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
      ) {
        return {
          value: null,
          error: `"${extension.name}" is set to an object but the JSON is not one.`,
        };
      }
      return { value: parsed, error: null };
    }
    default:
      return { value: raw, error: null };
  }
}

function summarize(status: number | null, errorCount: number, extensionCount: number): string {
  if (status === null) {
    return "No HTTP status set. RFC 9457 says the status member must match the response, so pick the code your server sends.";
  }
  const base = `${status} ${reasonPhrase(status)}`;
  const parts: string[] = [];
  if (errorCount > 0) {
    parts.push(`${errorCount} field error${errorCount === 1 ? "" : "s"}`);
  }
  if (extensionCount > 0) {
    parts.push(`${extensionCount} extension member${extensionCount === 1 ? "" : "s"}`);
  }
  return parts.length > 0
    ? `${base} problem with ${parts.join(" and ")}.`
    : `${base} problem using only the five standard members.`;
}

export function buildProblem(input: ProblemInput): ProblemBuild {
  const issues: ProblemIssue[] = [];
  const notes: string[] = [];
  const problem: Record<string, unknown> = {};

  const type = input.type.trim();
  const title = input.title.trim();
  const statusText = input.status.trim();
  const detail = input.detail.trim();
  const instance = input.instance.trim();

  let status: number | null = null;
  if (!statusText) {
    issues.push({
      level: "warning",
      code: "status-missing",
      message:
        "No status member. Generic HTTP clients then read only the response code, and a cached body loses the code that produced it.",
    });
  } else if (!STATUS_RE.test(statusText)) {
    issues.push({
      level: "error",
      code: "status-invalid",
      message: `"${statusText}" is not a three-digit HTTP status code. Use a number such as 422.`,
    });
  } else {
    status = Number(statusText);
    if (status < 100 || status > 599) {
      issues.push({
        level: "error",
        code: "status-range",
        message: `${status} is outside the 100-599 range that HTTP status codes use.`,
      });
      status = null;
    } else if (status < 400) {
      issues.push({
        level: "warning",
        code: "status-success",
        message: `${status} is a success or redirect code. Problem details describe errors, so a 4xx or 5xx code is expected.`,
      });
    }
  }

  const effectiveStatus = status;

  if (!type) {
    notes.push(
      "No type member: RFC 9457 treats the problem type as about:blank, which means the status code carries all the meaning.",
    );
  } else if (hasWhitespace(type)) {
    issues.push({
      level: "error",
      code: "type-whitespace",
      message: "The type URI contains whitespace. A URI reference cannot contain raw spaces.",
    });
  } else if (!SCHEME_RE.test(type) && !type.startsWith("/")) {
    issues.push({
      level: "warning",
      code: "type-relative",
      message: `"${type}" is a relative URI. RFC 9457 recommends absolute URIs or a full path such as /problems/validation-error, because a bare relative value resolves differently for each endpoint path.`,
    });
  }

  const isBlank = type === "" || type === "about:blank";

  if (isBlank) {
    const phrase = reasonPhrase(effectiveStatus);
    if (!title) {
      if (effectiveStatus !== null) {
        issues.push({
          level: "info",
          code: "title-defaulted",
          message: `The title is filled with "${phrase}" because about:blank problems should use the status reason phrase.`,
        });
        problem.title = phrase;
      }
    } else if (effectiveStatus !== null && title.toLowerCase() !== phrase.toLowerCase()) {
      issues.push({
        level: "warning",
        code: "title-not-phrase",
        message: `For about:blank the title should be the status phrase "${phrase}". "${title}" adds meaning that belongs in a real type URI.`,
      });
    }
  } else if (!title) {
    issues.push({
      level: "warning",
      code: "title-missing",
      message:
        "No title. It is the only human-readable summary a log reader gets without opening the type URI.",
    });
  }

  if (title && /\s{2,}/.test(input.title)) {
    notes.push(
      "The title contains repeated spaces. It is copied into logs and error banners as written.",
    );
  }

  if (detail && title && detail.toLowerCase() === title.toLowerCase()) {
    issues.push({
      level: "warning",
      code: "detail-duplicates-title",
      message:
        "detail repeats the title. RFC 9457 wants title to describe the problem type and detail to describe this occurrence.",
    });
  }

  if (detail.length > 1200) {
    issues.push({
      level: "warning",
      code: "detail-long",
      message:
        "The detail string is over 1,200 characters. Clients should not parse detail, and long text is often an internal stack trace.",
    });
  }

  if (/password|secret|api[_-]?key|bearer\s+[a-z0-9]/i.test(`${detail} ${title}`)) {
    issues.push({
      level: "warning",
      code: "detail-secret",
      message:
        "The text looks like it contains a credential or secret. Problem bodies reach logs, clients, and proxies.",
    });
  }

  if (instance) {
    if (hasWhitespace(instance)) {
      issues.push({
        level: "error",
        code: "instance-whitespace",
        message: "The instance URI contains whitespace. Percent-encode it or drop the member.",
      });
    } else if (!SCHEME_RE.test(instance) && !instance.startsWith("/")) {
      issues.push({
        level: "warning",
        code: "instance-relative",
        message: `"${instance}" is a bare relative URI. RFC 9457 recommends an absolute URI or a full path such as /requests/8f21c.`,
      });
    }
  }

  if (type) problem.type = type;
  if (title) problem.title = title;
  else if (problem.title === undefined && isBlank && effectiveStatus !== null) {
    problem.title = reasonPhrase(effectiveStatus);
  }
  if (effectiveStatus !== null) problem.status = effectiveStatus;
  if (detail) problem.detail = detail;
  if (instance) problem.instance = instance;

  if (!effectiveStatus && problem.status === undefined) {
    // No status member is valid; nothing to add.
  } else if (effectiveStatus !== null && effectiveStatus >= 400) {
    const expected = reasonPhrase(effectiveStatus);
    if (!problem.title) notes.push(`A title of "${expected}" would match this status.`);
  }

  const seenNames = new Set<string>();
  for (const extension of input.extensions) {
    const name = extension.name.trim();
    const rawValue = extension.value;

    if (!name) {
      if (rawValue.trim()) {
        issues.push({
          level: "warning",
          code: "extension-nameless",
          message: `A "${extension.kind}" extension row has a value but no name, so it was skipped.`,
        });
      }
      continue;
    }

    if (RESERVED_SET.has(name.toLowerCase())) {
      issues.push({
        level: "error",
        code: "extension-reserved",
        message: `"${name}" is a standard member and cannot be redefined as an extension. Change the name or edit the main field.`,
      });
      continue;
    }

    if (!EXTENSION_NAME_RE.test(name)) {
      issues.push({
        level: "warning",
        code: "extension-name-style",
        message: `"${name}" breaks the RFC 9457 naming guidance: start with a letter, use only letters, digits and underscores, and keep at least three characters, so the XML format can carry it too.`,
      });
    }

    if (seenNames.has(name)) {
      issues.push({
        level: "error",
        code: "extension-duplicate",
        message: `"${name}" appears more than once. JSON objects keep only one value per key, so the later row would silently replace the first.`,
      });
      continue;
    }
    seenNames.add(name);

    const parsed = parseExtensionValue(extension);
    if (parsed.error) {
      issues.push({ level: "error", code: "extension-value", message: parsed.error });
      continue;
    }

    problem[name] = parsed.value;
  }

  let builtErrors: Record<string, string>[] = [];

  if (input.errorsEnabled) {
    if (seenNames.has("errors")) {
      issues.push({
        level: "error",
        code: "errors-conflict",
        message:
          'The "errors" member is already set as a custom extension. Turn one of them off so the validation array is not replaced.',
      });
    }

    const rows = input.errors.filter(
      (row) => row.detail.trim() || row.pointer.trim() || row.parameter.trim(),
    );

    if (rows.length === 0) {
      issues.push({
        level: "warning",
        code: "errors-empty",
        message:
          "The validation array is enabled but has no rows. Send the member only when at least one field failed.",
      });
    }

    const pointers = new Set<string>();
    builtErrors = rows.map((row, index) => {
      const item: Record<string, string> = {};
      const rowDetail = row.detail.trim();
      const pointer = row.pointer.trim();
      const parameter = row.parameter.trim();

      if (!rowDetail) {
        issues.push({
          level: "error",
          code: "error-detail-missing",
          message: `Validation row ${index + 1} has no detail, and the detail member is how a client explains the failure.`,
        });
      }
      item.detail = rowDetail || "must be valid";

      if (pointer) {
        if (!pointer.startsWith("/") && !pointer.startsWith("#/")) {
          issues.push({
            level: "warning",
            code: "error-pointer",
            message: `Validation row ${index + 1} has pointer "${pointer}". Use a JSON Pointer such as #/age or /items/0/quantity.`,
          });
        }
        if (pointers.has(pointer)) {
          issues.push({
            level: "warning",
            code: "error-pointer-duplicate",
            message: `Two validation rows point at ${pointer}. A client that maps errors to fields will show only one.`,
          });
        }
        pointers.add(pointer);
        item.pointer = pointer;
      }

      if (parameter) {
        item.parameter = parameter;
      }

      return item;
    });

    if (builtErrors.length > 0 && !seenNames.has("errors")) {
      problem.errors = builtErrors;
    }
  }

  const extensionCount = Object.keys(problem).filter(
    (key) => !RESERVED_SET.has(key) && key !== "errors",
  ).length;

  const ok = issues.every((issue) => issue.level !== "error");
  const body = ok ? JSON.stringify(problem, null, 2) : "";
  const compactBody = ok ? JSON.stringify(problem) : "";

  const headers: { name: string; value: string }[] = [
    { name: "Content-Type", value: "application/problem+json" },
  ];

  if (effectiveStatus === 429) {
    notes.push(
      "For a 429 response, send Retry-After as a response header. RFC 9457 lets a problem type specify it, and it is not a body member.",
    );
  }

  if (effectiveStatus !== null && problem.title) {
    notes.push(
      `Send HTTP status ${effectiveStatus} on the response line as well. The status member is advisory, and proxies read only the real code.`,
    );
  }

  if (!detail && effectiveStatus !== null) {
    notes.push(
      "No detail member. That is allowed, but the client gets no hint about which input caused this occurrence.",
    );
  }

  const httpResponse =
    effectiveStatus === null
      ? ""
      : [
          `HTTP/1.1 ${effectiveStatus} ${reasonPhrase(effectiveStatus)}`,
          "Content-Type: application/problem+json",
          "",
          body,
        ].join("\n");

  return {
    ok,
    problem: ok ? problem : null,
    body,
    compactBody,
    contentType: "application/problem+json",
    headers,
    issues,
    notes,
    httpResponse,
    summary: summarize(effectiveStatus, builtErrors.length, extensionCount),
  };
}

export interface ProblemPreset {
  id: string;
  label: string;
  description: string;
  input: ProblemInput;
}

function preset(input: Partial<ProblemInput>): ProblemInput {
  return { ...emptyProblemInput(), ...input };
}

export const PROBLEM_PRESETS: ProblemPreset[] = [
  {
    id: "validation-422",
    label: "422 Validation",
    description: "Field-level errors with JSON Pointers, the pattern from RFC 9457 section 4.2",
    input: preset({
      type: "https://api.example.com/problems/validation-error",
      title: "Your request is not valid.",
      status: "422",
      detail: "Two fields failed validation. Fix them and send the request again.",
      instance: "/requests/8f21c7a4",
      errorsEnabled: true,
      errors: [
        { detail: "must be a positive integer", pointer: "#/age", parameter: "age" },
        {
          detail: "must be 'green', 'red' or 'blue'",
          pointer: "#/profile/color",
          parameter: "profile.color",
        },
      ],
    }),
  },
  {
    id: "not-found-404",
    label: "404 Not Found",
    description: "about:blank problem that relies on the status phrase alone",
    input: preset({
      status: "404",
      detail: "No order exists with that identifier.",
      instance: "/orders/9f30",
    }),
  },
  {
    id: "unauthorized-401",
    label: "401 Expired token",
    description: "Type URI plus a machine-readable reason and a login link",
    input: preset({
      type: "https://api.example.com/problems/token-expired",
      title: "The access token has expired.",
      status: "401",
      detail: "Request a new access token with the refresh token, then retry once.",
      instance: "/requests/2c71",
      extensions: [
        { name: "reason", kind: "string", value: "token_expired" },
        { name: "login_url", kind: "string", value: "https://app.example.com/login" },
      ],
    }),
  },
  {
    id: "conflict-409",
    label: "409 Conflict",
    description: "Version conflict with the current version exposed to the client",
    input: preset({
      type: "https://api.example.com/problems/version-conflict",
      title: "The resource changed since you loaded it.",
      status: "409",
      detail: "Your update used version 7, but the stored resource is at version 9.",
      extensions: [
        { name: "current_version", kind: "number", value: "9" },
        { name: "conflicting_fields", kind: "array", value: '["email", "shipping_address"]' },
      ],
    }),
  },
  {
    id: "rate-limit-429",
    label: "429 Rate limit",
    description: "Retry window in the body, with Retry-After called out for the header",
    input: preset({
      type: "https://api.example.com/problems/rate-limited",
      title: "Too many requests.",
      status: "429",
      detail: "The limit is 100 requests per minute per token. Retry after 30 seconds.",
      extensions: [
        { name: "retry_after_seconds", kind: "number", value: "30" },
        { name: "limit", kind: "number", value: "100" },
      ],
    }),
  },
  {
    id: "server-500",
    label: "500 Server error",
    description: "Opaque failure with a support identifier and no internal detail",
    input: preset({
      type: "https://api.example.com/problems/internal-error",
      title: "An unexpected error occurred.",
      status: "500",
      detail: "The request was not processed. Quote the trace identifier if you contact support.",
      extensions: [{ name: "trace_id", kind: "string", value: "01J8W3K6Q4Z9V2N7" }],
    }),
  },
];
