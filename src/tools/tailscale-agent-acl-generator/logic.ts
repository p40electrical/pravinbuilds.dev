/**
 * Pure Tailscale agent policy generator and rule parser.
 * Zero React, DOM, or network imports so the same logic runs in tests,
 * the browser tab, and the MCP adapter.
 */

export type PolicySyntax = "grants" | "acls";
export type WarningSeverity = "high" | "medium" | "info";
export type PolicyVerdict = "pass" | "review" | "risk";

export interface PolicyInput {
  agentTag?: string | null;
  tagOwners?: string | null;
  rules?: string | null;
  syntax?: PolicySyntax | null;
  includeTests?: boolean | null;
  includeComments?: boolean | null;
}

export interface PolicyWarning {
  severity: WarningSeverity;
  code: string;
  message: string;
  line?: number;
}

export interface PolicyRuleSummary {
  line: number;
  destination: string;
  protocol: string | null;
  ports: string[];
}

export interface GrantRule {
  src: string[];
  dst: string[];
  ip: string[];
}

export interface AclRule {
  action: "accept";
  src: string[];
  proto?: string;
  dst: string[];
}

export interface PolicyTest {
  src: string;
  proto?: string;
  accept: string[];
  deny?: string[];
}

export interface PolicySummary {
  ruleCount: number;
  destinationCount: number;
  accessRuleCount: number;
  testCount: number;
  high: number;
  medium: number;
  info: number;
}

export interface PolicySuccess {
  ok: true;
  policy: Record<string, unknown>;
  policyText: string;
  syntax: PolicySyntax;
  agentTag: string;
  tagOwners: string[];
  rules: PolicyRuleSummary[];
  grants: GrantRule[];
  acls: AclRule[];
  tests: PolicyTest[];
  warnings: PolicyWarning[];
  verdict: PolicyVerdict;
  summary: PolicySummary;
}

export interface PolicyFailure {
  ok: false;
  error: string;
  field?: string;
  line?: number;
  column?: number;
}

export type PolicyResult = PolicySuccess | PolicyFailure;

export const MAX_RULES_CHARS = 65_536;
export const MAX_RULE_LINES = 200;
export const MAX_PORT_TOKENS_PER_RULE = 128;
export const MAX_TEST_ENTRIES = 200;
export const MAX_TAG_LENGTH = 64;
export const MAX_TEST_RANGE_PORTS = 32;
export const WIDE_RANGE_THRESHOLD = 64;
export const DEFAULT_AGENT_TAG = "tag:ai-agent";
export const DEFAULT_TAG_OWNER = "autogroup:admin";
export const SAMPLE_DENY_IP = "192.0.2.3:443";

export const SAMPLE_AGENT_TAG = "tag:ai-agent";
export const SAMPLE_TAG_OWNERS = "autogroup:admin";
export const SAMPLE_RULES = `# Review agent: read Postgres, call the staging API, and scrape metrics.
tag:postgres tcp:5432
tag:staging-api tcp:443
tag:metrics tcp:9090`;

const TAG_NAME_RE = /^[a-z][a-z0-9-]*$/;
const GROUP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;
const SERVICE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const IPSET_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const HOST_ALIAS_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

const ALL_AUTOGROUPS = new Set([
  "member",
  "admin",
  "owner",
  "tagged",
  "shared",
  "internet",
  "self",
  "it-admin",
  "network-admin",
  "billing-admin",
  "auditor",
]);

const TAG_OWNER_AUTOGROUPS = new Set([
  "admin",
  "network-admin",
  "owner",
  "member",
  "it-admin",
  "billing-admin",
  "auditor",
]);

const PROTOCOL_ALIASES = new Set([
  "icmp",
  "igmp",
  "ipv4",
  "ip-in-ip",
  "tcp",
  "egp",
  "igp",
  "udp",
  "gre",
  "esp",
  "ah",
  "sctp",
]);

const PORT_CAPABLE_PROTOCOLS = new Set(["tcp", "udp", "sctp", "6", "17", "132"]);

type DestKind =
  | "tag"
  | "group"
  | "autogroup"
  | "svc"
  | "ipset"
  | "wildcard"
  | "ip"
  | "cidr"
  | "email"
  | "host";

interface DestinationInfo {
  value: string;
  kind: DestKind;
}

interface RuleGroup {
  protocol: string | null;
  ports: string[];
}

interface ParsedRule {
  line: number;
  destination: string;
  kind: DestKind;
  groups: RuleGroup[];
}

class PolicyInputError extends Error {
  field?: string;
  line?: number;
  column?: number;

  constructor(message: string, details: { field?: string; line?: number; column?: number } = {}) {
    super(message);
    this.name = "PolicyInputError";
    this.field = details.field;
    this.line = details.line;
    this.column = details.column;
  }
}

interface WarningBag {
  warnings: PolicyWarning[];
  seen: Set<string>;
  add(warning: PolicyWarning): void;
  addOnce(key: string, warning: PolicyWarning): void;
}

function createWarningBag(): WarningBag {
  const warnings: PolicyWarning[] = [];
  const seen = new Set<string>();
  return {
    warnings,
    seen,
    add(warning) {
      warnings.push(warning);
    },
    addOnce(key, warning) {
      if (seen.has(key)) return;
      seen.add(key);
      warnings.push(warning);
    },
  };
}

function clip(value: string, max = 48): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}...`;
}

function ruleError(message: string, line: number, column: number): PolicyInputError {
  return new PolicyInputError(message, { field: "rules", line, column });
}

function isValidTagName(name: string): boolean {
  return name.length > 0 && name.length <= MAX_TAG_LENGTH && TAG_NAME_RE.test(name);
}

function parseIpv4(value: string): number[] | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    octets.push(octet);
  }
  return octets;
}

function isValidIpv6(input: string): boolean {
  if (!input || input.includes("%") || !input.includes(":")) return false;
  if (!/^[0-9a-fA-F:.]+$/.test(input)) return false;

  let value = input;
  let embeddedIpv4Groups = 0;
  const lastColon = value.lastIndexOf(":");
  if (lastColon >= 0 && value.slice(lastColon + 1).includes(".")) {
    if (!parseIpv4(value.slice(lastColon + 1))) return false;
    value = value.slice(0, lastColon);
    embeddedIpv4Groups = 2;
  }
  if (value.includes(".")) return false;

  const doubleColons = value.split("::").length - 1;
  if (doubleColons > 1) return false;
  if (doubleColons === 1) {
    const [left, right] = value.split("::");
    const leftParts = left ? left.split(":") : [];
    const rightParts = right ? right.split(":") : [];
    if (leftParts.some((part) => !/^[0-9a-fA-F]{1,4}$/.test(part))) return false;
    if (rightParts.some((part) => !/^[0-9a-fA-F]{1,4}$/.test(part))) return false;
    return leftParts.length + rightParts.length + embeddedIpv4Groups < 8;
  }

  const parts = value.split(":");
  if (parts.some((part) => !/^[0-9a-fA-F]{1,4}$/.test(part))) return false;
  return parts.length + embeddedIpv4Groups === 8;
}

function parseIpOrCidr(raw: string): { kind: "ip" | "cidr"; value: string } | null {
  const slash = raw.indexOf("/");
  if (slash === -1) {
    if (parseIpv4(raw)) return { kind: "ip", value: raw };
    const inner = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
    if (isValidIpv6(inner)) return { kind: "ip", value: inner };
    return null;
  }
  if (raw.indexOf("/", slash + 1) !== -1) return null;
  const base = raw.slice(0, slash);
  const prefixText = raw.slice(slash + 1);
  if (!/^\d{1,3}$/.test(prefixText)) return null;
  const prefix = Number(prefixText);
  if (parseIpv4(base)) {
    if (prefix > 32) return null;
    return { kind: "cidr", value: raw };
  }
  const inner = base.startsWith("[") && base.endsWith("]") ? base.slice(1, -1) : base;
  if (isValidIpv6(inner)) {
    if (prefix > 128) return null;
    return { kind: "cidr", value: `${inner}/${prefix}` };
  }
  return null;
}

function ipv4ContainsTestAddress(destination: string): boolean {
  const slash = destination.indexOf("/");
  const base = slash === -1 ? destination : destination.slice(0, slash);
  const octets = parseIpv4(base);
  if (!octets) return false;
  if (slash === -1) return octets.join(".") === "192.0.2.3";
  const prefix = Number(destination.slice(slash + 1));
  const address = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const target = ((192 << 24) | (0 << 16) | (2 << 8) | 3) >>> 0;
  if (prefix === 0) return true;
  const mask = prefix === 32 ? 0xffffffff : (~0 << (32 - prefix)) >>> 0;
  return (address & mask) === (target & mask);
}

function parseDestination(raw: string, line: number, column: number): DestinationInfo {
  if (raw === "*") return { value: "*", kind: "wildcard" };

  const colon = raw.indexOf(":");
  if (colon > 0) {
    const prefix = raw.slice(0, colon).toLowerCase();
    const rest = raw.slice(colon + 1);
    if (prefix === "tag") {
      const lower = raw.toLowerCase();
      const name = lower.slice(4);
      if (!rest || !isValidTagName(name)) {
        throw ruleError(
          `Invalid tag "${clip(raw)}". Tags use "tag:" followed by a letter, then lowercase letters, numbers, or hyphens (max ${MAX_TAG_LENGTH} characters).`,
          line,
          column,
        );
      }
      return { value: `tag:${name}`, kind: "tag" };
    }
    if (prefix === "group") {
      if (!rest || !GROUP_NAME_RE.test(rest)) {
        throw ruleError(
          `Invalid group "${clip(raw)}". Use group:name (letters, numbers, dots, @, underscores, or hyphens).`,
          line,
          column,
        );
      }
      return { value: `group:${rest}`, kind: "group" };
    }
    if (prefix === "svc") {
      if (!rest || !SERVICE_NAME_RE.test(rest)) {
        throw ruleError(
          `Invalid service "${clip(raw)}". Use svc:name with letters, numbers, or hyphens.`,
          line,
          column,
        );
      }
      return { value: `svc:${rest}`, kind: "svc" };
    }
    if (prefix === "ipset") {
      if (!rest || !IPSET_NAME_RE.test(rest)) {
        throw ruleError(
          `Invalid IP set "${clip(raw)}". Use ipset:name with letters, numbers, or hyphens.`,
          line,
          column,
        );
      }
      return { value: `ipset:${rest}`, kind: "ipset" };
    }
    if (prefix === "autogroup") {
      const name = rest.toLowerCase();
      if (!ALL_AUTOGROUPS.has(name)) {
        throw ruleError(
          `Unknown autogroup "${clip(raw)}". Use a Tailscale autogroup such as autogroup:member or autogroup:internet.`,
          line,
          column,
        );
      }
      if (name === "self") {
        throw ruleError(
          "autogroup:self only matches a user's own devices and cannot be a destination for a tag identity. Use a destination tag instead.",
          line,
          column,
        );
      }
      return { value: `autogroup:${name}`, kind: "autogroup" };
    }
  }

  const ipOrCidr = parseIpOrCidr(raw);
  if (ipOrCidr) return ipOrCidr;

  if (raw.includes("@")) {
    if (!EMAIL_RE.test(raw)) {
      throw ruleError(
        `Invalid user destination "${clip(raw)}". Use a login email such as alice@example.com.`,
        line,
        column,
      );
    }
    return { value: raw, kind: "email" };
  }

  if (HOST_ALIAS_RE.test(raw) && !raw.includes(":")) {
    return { value: raw, kind: "host" };
  }

  throw ruleError(
    `Invalid destination "${clip(raw)}". Use tag:name, group:name, autogroup:name, svc:name, a host alias, user email, IP/CIDR, or "*". For protocol ports add a space, for example: tag:postgres tcp:5432.`,
    line,
    column,
  );
}

function normalizeProtocol(raw: string, line: number, column: number): string {
  const lower = raw.toLowerCase();
  if (/^\d{1,3}$/.test(lower)) {
    const number = Number(lower);
    if (number < 1 || number > 255) {
      throw ruleError("Protocol numbers must be between 1 and 255.", line, column);
    }
    return String(number);
  }
  if (PROTOCOL_ALIASES.has(lower)) return lower;
  throw ruleError(
    `Unknown protocol "${clip(raw)}". Use tcp, udp, icmp, sctp, or an IANA protocol number 1-255.`,
    line,
    column,
  );
}

function normalizePortSelector(raw: string, line: number, column: number): string {
  if (raw === "*") return "*";
  const range = /^(\d{1,5})-(\d{1,5})$/.exec(raw);
  if (range) {
    const start = Number(range[1]);
    const end = Number(range[2]);
    if (start < 1 || start > 65535) {
      throw ruleError(`Port ${range[1]} is out of range (1-65535).`, line, column);
    }
    if (end < 1 || end > 65535) {
      throw ruleError(`Port ${range[2]} is out of range (1-65535).`, line, column);
    }
    if (start > end) {
      throw ruleError(
        `Port range "${clip(raw)}" is reversed; the start must be less than or equal to the end.`,
        line,
        column,
      );
    }
    return `${start}-${end}`;
  }
  if (/^\d{1,5}$/.test(raw)) {
    const port = Number(raw);
    if (port < 1 || port > 65535) {
      throw ruleError(`Port ${raw} is out of range (1-65535).`, line, column);
    }
    return String(port);
  }
  throw ruleError(
    `Invalid port selector "${clip(raw)}". Use a port 1-65535, a range like 8000-8010, or "*".`,
    line,
    column,
  );
}

function portCovers(selector: string, target: number): boolean {
  if (selector === "*") return true;
  const range = /^(\d+)-(\d+)$/.exec(selector);
  if (range) return target >= Number(range[1]) && target <= Number(range[2]);
  return Number(selector) === target;
}

function rangeSpan(selector: string): number | null {
  const match = /^(\d+)-(\d+)$/.exec(selector);
  if (!match) return null;
  return Number(match[2]) - Number(match[1]) + 1;
}

interface ParsedPortToken {
  protocol: string | null;
  port: string;
  column: number;
}

function parsePortSpec(portText: string, portColumn: number, line: number): ParsedPortToken[] {
  const rawTokens = portText.split(",");
  const tokens: ParsedPortToken[] = [];
  let offset = 0;
  let currentProtocol: string | null = null;

  for (const rawToken of rawTokens) {
    if (tokens.length >= MAX_PORT_TOKENS_PER_RULE) {
      throw ruleError(
        `Too many port selectors on one rule (limit ${MAX_PORT_TOKENS_PER_RULE}). Split the rule across multiple lines.`,
        line,
        portColumn,
      );
    }
    const column = portColumn + offset;
    offset += rawToken.length + 1;
    if (!rawToken) {
      throw ruleError("Empty port entry in port list.", line, column);
    }

    let protocol: string | null = currentProtocol;
    let portSelector = rawToken;
    const colon = rawToken.indexOf(":");
    if (colon !== -1) {
      const protocolText = rawToken.slice(0, colon);
      portSelector = rawToken.slice(colon + 1);
      if (!protocolText) {
        throw ruleError("Missing protocol before ':' in port list.", line, column);
      }
      if (!portSelector) {
        throw ruleError(`Missing port after "${clip(protocolText)}:".`, line, column);
      }
      protocol = normalizeProtocol(protocolText, line, column);
      currentProtocol = protocol;
    }

    const port = normalizePortSelector(portSelector, line, column);
    if (protocol && !PORT_CAPABLE_PROTOCOLS.has(protocol) && port !== "*") {
      throw ruleError(
        `Protocol "${protocol}" does not support port numbers; use "${protocol}:*" instead.`,
        line,
        column,
      );
    }
    tokens.push({ protocol, port, column });
  }

  return tokens;
}

function normalizeAgentTag(raw: string): { tag: string; changed: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new PolicyInputError(
      "Agent tag is required, for example tag:ai-agent. A tag identity keeps the agent from authenticating as your user account.",
      { field: "agentTag" },
    );
  }
  if (!/^tag:/i.test(trimmed)) {
    throw new PolicyInputError(
      `Agent identity must be a tag starting with "tag:" (for example tag:ai-agent), not "${clip(trimmed)}". Untagged auth keys inherit the identity of the user who created them.`,
      { field: "agentTag" },
    );
  }
  const lower = trimmed.toLowerCase();
  const name = lower.slice(4);
  if (!isValidTagName(name)) {
    throw new PolicyInputError(
      `Invalid tag "${clip(trimmed)}". After "tag:", use a letter then lowercase letters, numbers, or hyphens (max ${MAX_TAG_LENGTH} characters), for example tag:ai-agent.`,
      { field: "agentTag" },
    );
  }
  const tag = `tag:${name}`;
  return { tag, changed: tag !== trimmed };
}

function parseTagOwners(raw: string, bag: WarningBag): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [DEFAULT_TAG_OWNER];

  const parts = trimmed
    .split(/[\n,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return [DEFAULT_TAG_OWNER];

  const owners: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    let normalized = part;
    const lower = part.toLowerCase();
    if (lower.startsWith("tag:")) {
      const name = lower.slice(4);
      if (!isValidTagName(name)) {
        throw new PolicyInputError(
          `Invalid tag owner "${clip(part)}". Tags use "tag:" followed by a letter, then lowercase letters, numbers, or hyphens.`,
          { field: "tagOwners" },
        );
      }
      normalized = `tag:${name}`;
      if (normalized !== part) {
        bag.addOnce(`normalized:${normalized}`, {
          severity: "info",
          code: "TAG_NORMALIZED",
          message: `Tag names are case-insensitive in Tailscale; normalized "${clip(part)}" to "${normalized}".`,
        });
      }
    } else if (lower.startsWith("group:")) {
      const rest = part.slice(6);
      if (!rest || !GROUP_NAME_RE.test(rest)) {
        throw new PolicyInputError(
          `Invalid group owner "${clip(part)}". Use group:name with letters, numbers, dots, @, underscores, or hyphens.`,
          { field: "tagOwners" },
        );
      }
      normalized = `group:${rest}`;
    } else if (lower.startsWith("autogroup:")) {
      const name = lower.slice(10);
      if (!TAG_OWNER_AUTOGROUPS.has(name)) {
        throw new PolicyInputError(
          `Invalid autogroup owner "${clip(part)}". Use a role autogroup such as autogroup:admin, autogroup:owner, or autogroup:network-admin.`,
          { field: "tagOwners" },
        );
      }
      normalized = `autogroup:${name}`;
    } else if (EMAIL_RE.test(part)) {
      normalized = part;
    } else {
      throw new PolicyInputError(
        `Invalid tag owner "${clip(part)}". Use a login email, group:name, autogroup:admin (or another role autogroup), or another tag.`,
        { field: "tagOwners" },
      );
    }

    if (!seen.has(normalized)) {
      seen.add(normalized);
      owners.push(normalized);
    }
  }

  if (owners.some((owner) => owner === "autogroup:member")) {
    bag.add({
      severity: "high",
      code: "BROAD_TAG_OWNER",
      message:
        "autogroup:member lets any tailnet member create devices and auth keys with this agent tag. Restrict tagOwners to admins or a specific group.",
    });
  }

  return owners.length > 0 ? owners : [DEFAULT_TAG_OWNER];
}

interface TokenWithColumn {
  value: string;
  column: number;
}

function tokenizeContent(content: string): TokenWithColumn[] {
  const tokens: TokenWithColumn[] = [];
  let index = 0;
  while (index < content.length) {
    while (index < content.length && /\s/.test(content[index])) index += 1;
    if (index >= content.length) break;
    const start = index;
    while (index < content.length && !/\s/.test(content[index])) index += 1;
    tokens.push({ value: content.slice(start, index), column: start + 1 });
  }
  return tokens;
}

function addDestinationWarnings(
  info: DestinationInfo,
  agentTag: string,
  line: number,
  bag: WarningBag,
): void {
  if (info.kind === "wildcard") {
    bag.addOnce("dest:wildcard", {
      severity: "high",
      code: "WILDCARD_DESTINATION",
      message: `Rule on line ${line} uses "*" as the destination, which allows the agent to reach every tailnet device. List specific tags, hosts, or CIDRs instead.`,
      line,
    });
    return;
  }
  if (info.kind === "autogroup") {
    if (info.value === "autogroup:internet") {
      bag.addOnce("dest:internet", {
        severity: "medium",
        code: "EXIT_NODE_ACCESS",
        message: `Rule on line ${line} grants autogroup:internet, allowing the agent to route internet traffic through exit nodes.`,
        line,
      });
    } else {
      bag.addOnce(`dest:${info.value}`, {
        severity: "medium",
        code: "BROAD_AUTOGROUP",
        message: `Destination "${info.value}" targets a broad set of user devices. Prefer a specific destination tag for an agent.`,
        line,
      });
    }
    return;
  }
  if (info.kind === "cidr" && (info.value === "0.0.0.0/0" || info.value === "::/0")) {
    bag.addOnce(`dest:all:${info.value}`, {
      severity: "high",
      code: "ALL_ADDRESSES",
      message: `Destination "${info.value}" matches every IPv4 or IPv6 address. Narrow the CIDR to the subnet the agent needs.`,
      line,
    });
    return;
  }
  if (info.kind === "tag") {
    if (info.value === agentTag) {
      bag.addOnce(`dest:self:${info.value}`, {
        severity: "medium",
        code: "AGENT_SELF_ACCESS",
        message: `Destination "${info.value}" matches the agent's own tag, so agents with this tag can reach each other.`,
        line,
      });
    }
    return;
  }
  if (info.kind === "group") {
    bag.addOnce(`dest:group:${info.value}`, {
      severity: "info",
      code: "UNMANAGED_GROUP",
      message: `Group "${info.value}" must exist in your policy's groups section or synced identity provider; this snippet does not define it.`,
      line,
    });
    return;
  }
  if (info.kind === "svc") {
    bag.addOnce(`dest:svc:${info.value}`, {
      severity: "info",
      code: "UNMANAGED_SERVICE",
      message: `Service "${info.value}" must exist in your tailnet; this snippet does not define it.`,
      line,
    });
    return;
  }
  if (info.kind === "ipset") {
    bag.addOnce(`dest:ipset:${info.value}`, {
      severity: "info",
      code: "UNMANAGED_IP_SET",
      message: `IP set "${info.value}" must exist in your policy's ipsets section; this snippet does not define it.`,
      line,
    });
    return;
  }
  if (info.kind === "host") {
    bag.addOnce(`dest:host:${info.value}`, {
      severity: "info",
      code: "UNMANAGED_HOST",
      message: `Host alias "${info.value}" must exist in your policy's hosts section; this snippet does not define it.`,
      line,
    });
    return;
  }
  if (info.kind === "email") {
    bag.addOnce(`dest:email:${info.value}`, {
      severity: "info",
      code: "USER_DESTINATION",
      message: `Rule on line ${line} targets devices signed in as "${info.value}". Tag identity rules are usually more stable than user-owned destinations.`,
      line,
    });
  }
}

function parseRules(
  rulesText: string,
  agentTag: string,
  syntax: PolicySyntax,
  bag: WarningBag,
): ParsedRule[] {
  const lines = rulesText.split(/\r\n|\r|\n/);
  const parsed: ParsedRule[] = [];
  let sshNoteAdded = false;

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    const lineNumber = index + 1;
    const commentIndex = rawLine.indexOf("#");
    const content = commentIndex === -1 ? rawLine : rawLine.slice(0, commentIndex);
    if (!content.trim()) continue;

    if (parsed.length >= MAX_RULE_LINES) {
      throw new PolicyInputError(
        `Too many permission rules: the limit is ${MAX_RULE_LINES} rule lines.`,
        { field: "rules", line: lineNumber, column: 1 },
      );
    }

    const tokens = tokenizeContent(content);
    let destText: string;
    let destColumn: number;
    let portText: string;
    let portColumn: number;

    if (tokens.length === 1) {
      const value = tokens[0].value;
      const colon = value.lastIndexOf(":");
      const singleSelector = /^(?:tag|group|svc|autogroup|ipset):[^:]+$/i.test(value);
      if (colon <= 0) {
        throw ruleError(
          `Missing destination before "${clip(value)}". Use "<destination> <ports>", for example "tag:postgres 5432".`,
          lineNumber,
          tokens[0].column,
        );
      }
      if (colon === value.length - 1 || singleSelector) {
        throw ruleError(
          `Missing port selector after "${clip(value)}". Use "<destination> <ports>", for example "tag:postgres 5432".`,
          lineNumber,
          tokens[0].column,
        );
      }
      destText = value.slice(0, colon);
      if (/^(?:tcp|udp|icmp|icmpv6|sctp|igmp|gre|esp|ah)$/i.test(destText)) {
        throw ruleError(
          `Missing destination before "${clip(value)}". Use "<destination> <ports>", for example "tag:postgres ${value}".`,
          lineNumber,
          tokens[0].column,
        );
      }
      portText = value.slice(colon + 1);
      destColumn = tokens[0].column;
      portColumn = tokens[0].column + colon + 1;
    } else if (tokens.length === 2) {
      destText = tokens[0].value;
      destColumn = tokens[0].column;
      portText = tokens[1].value;
      portColumn = tokens[1].column;
    } else {
      throw ruleError(
        `Unexpected extra token "${clip(tokens[2].value)}". Put one destination and one port list per line.`,
        lineNumber,
        tokens[2].column,
      );
    }

    const destination = parseDestination(destText, lineNumber, destColumn);
    if (destination.kind === "tag" && destination.value !== destText) {
      bag.addOnce(`normalized:${destination.value}`, {
        severity: "info",
        code: "TAG_NORMALIZED",
        message: `Tag names are case-insensitive in Tailscale; normalized "${clip(destText)}" to "${destination.value}".`,
        line: lineNumber,
      });
    }

    const portTokens = parsePortSpec(portText, portColumn, lineNumber);

    const effectKey = destination.value;
    // Preserve port list order while grouping by protocol (sticky protocol prefixes stay scoped to one line).
    const groupSets = new Map<string, { group: RuleGroup; seen: Set<string> }>();
    for (const token of portTokens) {
      const key = token.protocol ?? "";
      let entry = groupSets.get(key);
      if (!entry) {
        entry = { group: { protocol: token.protocol, ports: [] }, seen: new Set<string>() };
        groupSets.set(key, entry);
      }
      const { group, seen } = entry;
      if (token.port === "*" && group.ports.length > 0) {
        throw ruleError(
          `"*" must be the only port selector for ${token.protocol ? `protocol "${token.protocol}"` : "plain ports"} on this rule.`,
          lineNumber,
          token.column,
        );
      }
      if (seen.has("*")) {
        throw ruleError(
          `Port "${token.port}" cannot be combined with "*" for the same protocol on this rule.`,
          lineNumber,
          token.column,
        );
      }
      if (!seen.has(token.port)) {
        seen.add(token.port);
        group.ports.push(token.port);
      }
    }

    const groupList = [...groupSets.values()].map((entry) => entry.group);
    addDestinationWarnings(destination, agentTag, lineNumber, bag);

    for (const group of groupList) {
      const portCapable = group.protocol === null || PORT_CAPABLE_PROTOCOLS.has(group.protocol);
      if (group.ports.length === 1 && group.ports[0] === "*" && portCapable) {
        if (group.protocol) {
          bag.add({
            severity: "high",
            code: "WILDCARD_PORTS",
            message: `Rule on line ${lineNumber} allows every ${group.protocol} port on "${effectKey}". List only the ports the agent needs.`,
            line: lineNumber,
          });
        } else {
          bag.add({
            severity: "high",
            code: "WILDCARD_PORTS",
            message: `Rule on line ${lineNumber} allows every port and protocol on "${effectKey}". List only the ports the agent needs.`,
            line: lineNumber,
          });
        }
      }
      if (syntax === "grants" && group.protocol === null) {
        const plainPorts = group.ports.filter((port) => port !== "*");
        if (plainPorts.length > 0) {
          bag.add({
            severity: "medium",
            code: "PLAIN_PORT_PROTOCOL",
            message: `Rule on line ${lineNumber} uses ${plainPorts.map((port) => `"${port}"`).join(", ")} without a protocol in grants, which allows every protocol that supports ports. Prefix with tcp: or udp: if the agent needs only one.`,
            line: lineNumber,
          });
        }
      }
      for (const port of group.ports) {
        const span = rangeSpan(port);
        if (span !== null && span > WIDE_RANGE_THRESHOLD) {
          bag.add({
            severity: "medium",
            code: "WIDE_PORT_RANGE",
            message: `Port range ${port} on line ${lineNumber} spans ${span} ports. Confirm the agent needs the whole range.`,
            line: lineNumber,
          });
        }
        if (!sshNoteAdded && portCovers(port, 22)) {
          sshNoteAdded = true;
          bag.add({
            severity: "info",
            code: "SSH_PORT_NOTE",
            message:
              "Port 22 opens standard SSH over Tailscale. Interactive Tailscale SSH sessions also require an ssh section in the policy file.",
            line: lineNumber,
          });
        }
      }
    }

    parsed.push({
      line: lineNumber,
      destination: destination.value,
      kind: destination.kind,
      groups: groupList,
    });
  }

  const undeclaredTags = [
    ...new Set(
      parsed
        .filter((rule) => rule.kind === "tag" && rule.destination !== agentTag)
        .map((rule) => rule.destination),
    ),
  ];
  if (undeclaredTags.length > 0) {
    bag.add({
      severity: "info",
      code: "UNDECLARED_DEST_TAGS",
      message: `Destination tags ${undeclaredTags.map((tag) => `"${tag}"`).join(", ")} are not declared in this snippet's tagOwners. Keep their existing tagOwners entries when merging, or declare them before saving.`,
    });
  }

  return parsed;
}

function formatEndpointHost(rule: ParsedRule): string {
  if (rule.kind === "ip" && rule.destination.includes(":") && !rule.destination.startsWith("[")) {
    return `[${rule.destination}]`;
  }
  return rule.destination;
}

function isTestableKind(kind: DestKind): boolean {
  return kind === "tag" || kind === "email" || kind === "host" || kind === "ip";
}

function destinationMayMatchTestIp(rule: ParsedRule): boolean {
  switch (rule.kind) {
    case "wildcard":
    case "autogroup":
    case "host":
    case "ipset":
      return true;
    case "ip":
    case "cidr":
      return ipv4ContainsTestAddress(rule.destination);
    default:
      return false;
  }
}

function rulesCouldAllowTestIp(rules: ParsedRule[]): boolean {
  for (const rule of rules) {
    if (!destinationMayMatchTestIp(rule)) continue;
    for (const group of rule.groups) {
      if (!(group.protocol === null || group.protocol === "tcp" || group.protocol === "6")) {
        continue;
      }
      if (group.ports.some((port) => portCovers(port, 443))) return true;
    }
  }
  return false;
}

interface TestDraft {
  protocol: string | null;
  accept: string[];
}

function buildTests(
  rules: ParsedRule[],
  agentTag: string,
  bag: WarningBag,
): { tests: PolicyTest[]; denyAdded: boolean } {
  const testGroups = new Map<string, TestDraft>();
  const acceptSeen = new Set<string>();
  let acceptCount = 0;
  let truncated = false;

  const addEndpoint = (protocol: string | null, endpoint: string) => {
    const key = `${protocol ?? ""}|${endpoint}`;
    if (acceptSeen.has(key)) return;
    if (acceptCount >= MAX_TEST_ENTRIES) {
      if (!truncated) {
        truncated = true;
        bag.addOnce("tests:truncated", {
          severity: "info",
          code: "TESTS_TRUNCATED",
          message: `Generated accept assertions were capped at ${MAX_TEST_ENTRIES} endpoints; add any remaining assertions manually.`,
        });
      }
      return;
    }
    acceptSeen.add(key);
    acceptCount += 1;
    const groupKey = protocol ?? "";
    let draft = testGroups.get(groupKey);
    if (!draft) {
      draft = { protocol, accept: [] };
      testGroups.set(groupKey, draft);
    }
    draft.accept.push(endpoint);
  };

  for (const rule of rules) {
    if (rule.kind === "cidr") {
      bag.addOnce("tests:cidr", {
        severity: "info",
        code: "TESTS_SKIPPED_CIDR",
        message:
          "Tailscale tests cannot assert CIDR ranges, so CIDR destinations are not covered by generated accept tests.",
      });
      continue;
    }
    if (!isTestableKind(rule.kind)) {
      bag.addOnce("tests:selector", {
        severity: "info",
        code: "TESTS_SKIPPED_SELECTOR",
        message:
          'Tailscale tests require a concrete device identity (tag, user email, host alias, or IPv4 address). Wildcard, autogroup, group, service, and IP set destinations are not asserted in "accept".',
      });
      continue;
    }
    if (rule.kind === "ip" && rule.destination.includes(":")) {
      bag.addOnce("tests:ipv6", {
        severity: "info",
        code: "TESTS_SKIPPED_IPV6",
        message:
          "IPv6 destination tests are skipped because test endpoint formatting varies by Tailscale client version; add an assertion manually if needed.",
      });
      continue;
    }
    const host = formatEndpointHost(rule);
    for (const group of rule.groups) {
      const protocol = group.protocol;
      if (protocol !== null && !PORT_CAPABLE_PROTOCOLS.has(protocol)) {
        if (protocol === "icmp" && group.ports.length === 1 && group.ports[0] === "*") {
          addEndpoint("icmp", `${host}:0`);
        } else if (protocol === "icmp") {
          bag.addOnce("tests:icmp", {
            severity: "info",
            code: "TESTS_SKIPPED_PROTOCOL",
            message:
              "Accept tests are generated for TCP, UDP, SCTP, and icmp:*. Rules using other protocols are not asserted automatically.",
          });
        } else {
          bag.addOnce("tests:protocol", {
            severity: "info",
            code: "TESTS_SKIPPED_PROTOCOL",
            message:
              "Accept tests are generated for TCP, UDP, SCTP, and ICMP. Rules using other protocols are not asserted automatically.",
          });
        }
        continue;
      }
      for (const port of group.ports) {
        if (port === "*") {
          bag.addOnce("tests:wildcard-port", {
            severity: "info",
            code: "TESTS_SKIPPED_WILDCARD_PORT",
            message:
              'Rules using port "*" have no concrete ports to assert. Replace "*" with explicit ports if you want generated test coverage.',
          });
          continue;
        }
        const span = rangeSpan(port);
        if (span !== null) {
          if (span > MAX_TEST_RANGE_PORTS) {
            bag.addOnce("tests:wide-range", {
              severity: "info",
              code: "TESTS_SKIPPED_WIDE_RANGE",
              message: `Port ranges wider than ${MAX_TEST_RANGE_PORTS} ports are not expanded into individual test assertions.`,
            });
            continue;
          }
          const range = /^(\d+)-(\d+)$/.exec(port);
          if (!range) continue;
          const start = Number(range[1]);
          const end = Number(range[2]);
          for (let value = start; value <= end; value += 1) {
            addEndpoint(protocol, `${host}:${value}`);
          }
        } else {
          addEndpoint(protocol, `${host}:${port}`);
        }
      }
    }
  }

  const tests: PolicyTest[] = [...testGroups.values()].map((draft) => {
    const test: PolicyTest = { src: agentTag, accept: draft.accept };
    if (draft.protocol) test.proto = draft.protocol;
    return test;
  });

  let denyAdded = false;
  if (tests.length > 0 && !rulesCouldAllowTestIp(rules)) {
    const denyIndex = tests.findIndex(
      (test) =>
        !test.proto ||
        test.proto === "tcp" ||
        test.proto === "udp" ||
        test.proto === "6" ||
        test.proto === "17",
    );
    if (denyIndex !== -1) {
      tests[denyIndex] = { ...tests[denyIndex], deny: [SAMPLE_DENY_IP] };
      denyAdded = true;
    }
  }

  return { tests, denyAdded };
}

function buildGrants(rules: ParsedRule[], agentTag: string): GrantRule[] {
  const grants: GrantRule[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    const ip: string[] = [];
    for (const group of rule.groups) {
      for (const port of group.ports) {
        ip.push(group.protocol ? `${group.protocol}:${port}` : port);
      }
    }
    const key = `${rule.destination}|${ip.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    grants.push({ src: [agentTag], dst: [rule.destination], ip });
  }
  return grants;
}

function buildAcls(rules: ParsedRule[], agentTag: string): AclRule[] {
  const acls: AclRule[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    const host = formatEndpointHost(rule);
    for (const group of rule.groups) {
      const dst = `${host}:${group.ports.join(",")}`;
      const key = `${group.protocol ?? ""}|${dst}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const acl: AclRule = { action: "accept", src: [agentTag], dst: [dst] };
      if (group.protocol) acl.proto = group.protocol;
      acls.push(acl);
    }
  }
  return acls;
}

function inlineStringArray(values: readonly string[]): string {
  return `[${values.map((value) => JSON.stringify(value)).join(", ")}]`;
}

function renderAnnotatedPolicy(args: {
  agentTag: string;
  tagOwners: string[];
  syntax: PolicySyntax;
  grants: GrantRule[];
  acls: AclRule[];
  tests: PolicyTest[];
  denyAdded: boolean;
}): string {
  const { agentTag, tagOwners, syntax, grants, acls, tests, denyAdded } = args;
  const lines: string[] = [];

  lines.push(
    `// Tailscale agent policy for ${agentTag} using ${syntax === "grants" ? "grants (recommended)" : "classic ACLs"}.`,
  );
  lines.push(
    "// Merge these sections into your tailnet policy file; do not overwrite rules you still need.",
  );
  lines.push(
    `// Join the agent with an auth key or OAuth client that carries ${agentTag} so the node`,
  );
  lines.push("// authenticates as the tag identity, not as your user account:");
  lines.push("//   tailscale up --auth-key=<tagged-auth-key>");
  lines.push("{");

  const blocks: string[][] = [];

  const ownerBlock: string[] = [];
  ownerBlock.push(`  // Only these owners can assign ${agentTag} to devices and auth keys.`);
  ownerBlock.push('  "tagOwners": {');
  ownerBlock.push(`    ${JSON.stringify(agentTag)}: ${inlineStringArray(tagOwners)},`);
  ownerBlock.push("  },");
  blocks.push(ownerBlock);

  if (syntax === "grants") {
    const grantBlock: string[] = [];
    grantBlock.push(
      "  // Grants are deny-by-default; the agent only gets the destinations and ports listed.",
    );
    if (grants.length === 0) {
      grantBlock.push('  "grants": [],');
    } else {
      grantBlock.push('  "grants": [');
      for (const grant of grants) {
        grantBlock.push("    {");
        grantBlock.push(`      "src": ${inlineStringArray(grant.src)},`);
        grantBlock.push(`      "dst": ${inlineStringArray(grant.dst)},`);
        grantBlock.push(`      "ip": ${inlineStringArray(grant.ip)},`);
        grantBlock.push("    },");
      }
      grantBlock.push("  ],");
    }
    blocks.push(grantBlock);
  } else {
    const aclBlock: string[] = [];
    aclBlock.push(
      "  // Classic ACLs are deny-by-default; the agent only gets the rules listed below.",
    );
    if (acls.length === 0) {
      aclBlock.push('  "acls": [],');
    } else {
      aclBlock.push('  "acls": [');
      for (const acl of acls) {
        aclBlock.push("    {");
        aclBlock.push('      "action": "accept",');
        aclBlock.push(`      "src": ${inlineStringArray(acl.src)},`);
        if (acl.proto) aclBlock.push(`      "proto": ${JSON.stringify(acl.proto)},`);
        aclBlock.push(`      "dst": ${inlineStringArray(acl.dst)},`);
        aclBlock.push("    },");
      }
      aclBlock.push("  ],");
    }
    blocks.push(aclBlock);
  }

  if (tests.length > 0) {
    const testBlock: string[] = [];
    testBlock.push(
      denyAdded
        ? `  // Tests run when the policy changes. They assert allowed ports and deny public test IP ${SAMPLE_DENY_IP}.`
        : "  // Tests run when the policy changes and assert the allowed ports listed below.",
    );
    testBlock.push('  "tests": [');
    for (const test of tests) {
      testBlock.push("    {");
      testBlock.push(`      "src": ${JSON.stringify(test.src)},`);
      if (test.proto) testBlock.push(`      "proto": ${JSON.stringify(test.proto)},`);
      testBlock.push(`      "accept": ${inlineStringArray(test.accept)},`);
      if (test.deny && test.deny.length > 0) {
        testBlock.push(`      "deny": ${inlineStringArray(test.deny)},`);
      }
      testBlock.push("    },");
    }
    testBlock.push("  ],");
    blocks.push(testBlock);
  }

  for (let index = 0; index < blocks.length; index += 1) {
    if (index > 0) lines.push("");
    lines.push(...blocks[index]);
  }
  lines.push("}");
  return `${lines.join("\n")}\n`;
}

export function formatPolicyFailure(failure: PolicyFailure): string {
  if (failure.line !== undefined) {
    const column = failure.column !== undefined ? `, column ${failure.column}` : "";
    return `${failure.error} (line ${failure.line}${column})`;
  }
  return failure.error;
}

export function generateAgentPolicy(input: PolicyInput = {}): PolicyResult {
  try {
    if (
      input.agentTag !== undefined &&
      input.agentTag !== null &&
      typeof input.agentTag !== "string"
    ) {
      throw new PolicyInputError('"agentTag" must be a string.', { field: "agentTag" });
    }
    if (
      input.tagOwners !== undefined &&
      input.tagOwners !== null &&
      typeof input.tagOwners !== "string"
    ) {
      throw new PolicyInputError('"tagOwners" must be a string.', { field: "tagOwners" });
    }
    if (input.rules !== undefined && input.rules !== null && typeof input.rules !== "string") {
      throw new PolicyInputError('"rules" must be a string.', { field: "rules" });
    }
    if (
      input.syntax !== undefined &&
      input.syntax !== null &&
      input.syntax !== "grants" &&
      input.syntax !== "acls"
    ) {
      throw new PolicyInputError('"syntax" must be "grants" or "acls".', { field: "syntax" });
    }

    const bag = createWarningBag();
    const rawAgentTag = typeof input.agentTag === "string" ? input.agentTag : "";
    const { tag: agentTag, changed: agentTagChanged } = normalizeAgentTag(rawAgentTag);
    if (agentTagChanged) {
      bag.addOnce(`normalized:${agentTag}`, {
        severity: "info",
        code: "TAG_NORMALIZED",
        message: `Tag names are case-insensitive in Tailscale; normalized "${clip(rawAgentTag.trim())}" to "${agentTag}".`,
      });
    }

    const rawOwners = typeof input.tagOwners === "string" ? input.tagOwners : "";
    const tagOwners = parseTagOwners(rawOwners, bag);

    const rulesText = typeof input.rules === "string" ? input.rules : "";
    if (rulesText.length > MAX_RULES_CHARS) {
      throw new PolicyInputError(
        `Permission rules exceed the ${MAX_RULES_CHARS.toLocaleString("en-US")} character limit.`,
        { field: "rules" },
      );
    }

    const syntax: PolicySyntax = input.syntax === "acls" ? "acls" : "grants";
    const parsedRules = parseRules(rulesText, agentTag, syntax, bag);
    if (parsedRules.length === 0) {
      bag.add({
        severity: "info",
        code: "NO_RULES",
        message: `No permission rules were added, so ${agentTag} is denied all traffic by default.`,
      });
    }

    const includeTests = input.includeTests !== false;
    const includeComments = input.includeComments !== false;

    const grants = syntax === "grants" ? buildGrants(parsedRules, agentTag) : [];
    const acls = syntax === "acls" ? buildAcls(parsedRules, agentTag) : [];
    const { tests, denyAdded } = includeTests
      ? buildTests(parsedRules, agentTag, bag)
      : { tests: [] as PolicyTest[], denyAdded: false };

    const policy: Record<string, unknown> = {
      tagOwners: { [agentTag]: tagOwners },
    };
    if (syntax === "grants") policy.grants = grants;
    else policy.acls = acls;
    if (tests.length > 0) policy.tests = tests;

    const policyText = includeComments
      ? renderAnnotatedPolicy({
          agentTag,
          tagOwners,
          syntax,
          grants,
          acls,
          tests,
          denyAdded,
        })
      : `${JSON.stringify(policy, null, 2)}\n`;

    const rules: PolicyRuleSummary[] = [];
    for (const rule of parsedRules) {
      for (const group of rule.groups) {
        rules.push({
          line: rule.line,
          destination: rule.destination,
          protocol: group.protocol,
          ports: [...group.ports],
        });
      }
    }

    const high = bag.warnings.filter((warning) => warning.severity === "high").length;
    const medium = bag.warnings.filter((warning) => warning.severity === "medium").length;
    const info = bag.warnings.filter((warning) => warning.severity === "info").length;
    const verdict: PolicyVerdict = high > 0 ? "risk" : medium > 0 ? "review" : "pass";

    const summary: PolicySummary = {
      ruleCount: parsedRules.length,
      destinationCount: new Set(parsedRules.map((rule) => rule.destination)).size,
      accessRuleCount: syntax === "grants" ? grants.length : acls.length,
      testCount: tests.length,
      high,
      medium,
      info,
    };

    return {
      ok: true,
      policy,
      policyText,
      syntax,
      agentTag,
      tagOwners,
      rules,
      grants,
      acls,
      tests,
      warnings: bag.warnings,
      verdict,
      summary,
    };
  } catch (error) {
    if (error instanceof PolicyInputError) {
      const failure: PolicyFailure = { ok: false, error: error.message };
      if (error.field !== undefined) failure.field = error.field;
      if (error.line !== undefined) failure.line = error.line;
      if (error.column !== undefined) failure.column = error.column;
      return failure;
    }
    return { ok: false, error: "Could not generate a policy from the supplied input." };
  }
}
