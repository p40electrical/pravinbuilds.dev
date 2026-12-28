import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPTIONS,
  escapeExecArg,
  generateSystemdUnit,
  HARDENING_DIRECTIVES,
  MAX_INPUT_CHARS,
  SAMPLE_COMMAND,
  SAMPLE_OPTIONS,
} from "./logic";

function expectOk(result: ReturnType<typeof generateSystemdUnit>) {
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

describe("systemd-unit-generator logic", () => {
  it("builds a complete unit from the sample command and options", () => {
    const result = expectOk(generateSystemdUnit(SAMPLE_COMMAND, SAMPLE_OPTIONS));
    const unit = result.data;

    expect(unit).toContain("# /etc/systemd/system/inventory-api.service");
    expect(unit).toContain("[Unit]\nDescription=Inventory API backend");
    expect(unit).toContain("After=network-online.target");
    expect(unit).toContain("Wants=network-online.target");
    expect(unit).toContain("Type=simple");
    expect(unit).toContain("User=inventory");
    expect(unit).toContain("Group=inventory");
    expect(unit).toContain("WorkingDirectory=/opt/inventory-api");
    expect(unit).toContain("Environment=NODE_ENV=production");
    expect(unit).toContain("Environment=PORT=3000");
    expect(unit).toContain("Environment=LOG_FORMAT=json");
    expect(unit).toContain("EnvironmentFile=/etc/inventory-api/env");
    expect(unit).toContain(
      "ExecStart=/usr/bin/node /opt/inventory-api/server.js --config /opt/inventory-api/config.toml",
    );
    expect(unit).toContain("Restart=on-failure");
    expect(unit).toContain("RestartSec=5");
    expect(unit).toContain("MemoryMax=512M");
    expect(unit).toContain("[Install]\nWantedBy=multi-user.target");
    expect(unit.endsWith("WantedBy=multi-user.target\n")).toBe(true);

    expect(result.unitPath).toBe("/etc/systemd/system/inventory-api.service");
    expect(result.installCommands[0]).toBe(
      "sudo install -m 644 inventory-api.service /etc/systemd/system/inventory-api.service",
    );
    expect(result.stats.environmentVariables).toBe(3);
    expect(result.stats.hardeningDirectives).toBe(HARDENING_DIRECTIVES.length);
    expect(result.stats.warnings).toBe(result.warnings.length);
  });

  it("reports empty and oversized input without throwing", () => {
    const empty = generateSystemdUnit("   \n  ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error).toContain("Enter a command");
      expect(empty.field).toBe("command");
    }

    const tooLong = generateSystemdUnit(`node /opt/app/server.js ${"a".repeat(MAX_INPUT_CHARS)}`);
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error).toContain("limit");
  });

  it("reports malformed quotes and shell syntax with line and column", () => {
    const unterminated = generateSystemdUnit('node /opt/app/server.js "unterminated');
    expect(unterminated.ok).toBe(false);
    if (!unterminated.ok) {
      expect(unterminated.error).toContain("Unterminated double quote");
      expect(unterminated.line).toBe(1);
      expect(unterminated.column).toBe(25);
    }

    const chained = generateSystemdUnit("cd /opt/app && node server.js && echo done");
    expect(chained.ok).toBe(false);
    if (!chained.ok) {
      expect(chained.error).toContain("&&");
      expect(chained.line).toBe(1);
      expect(chained.column).toBe(31);
    }

    const pipe = generateSystemdUnit("node /opt/app/server.js | tee /var/log/app.log");
    expect(pipe.ok).toBe(false);
    if (!pipe.ok) {
      expect(pipe.error).toContain("pipes");
      expect(pipe.column).toBe(25);
    }

    const relative = generateSystemdUnit("./server");
    expect(relative.ok).toBe(false);
    if (!relative.ok) expect(relative.error).toContain("relative path");
  });

  it("moves a leading `cd /path &&` into WorkingDirectory", () => {
    const result = expectOk(
      generateSystemdUnit("cd /srv/worker && PORT=8080 /usr/bin/env python3 worker.py", {
        ...DEFAULT_OPTIONS,
        serviceName: "worker.service",
        user: "worker",
      }),
    );

    expect(result.unitPath).toBe("/etc/systemd/system/worker.service");
    expect(result.data).toContain("WorkingDirectory=/srv/worker");
    expect(result.data).toContain("ExecStart=/usr/bin/env python3 worker.py");
    expect(result.data).toContain("Environment=PORT=8080");
    expect(result.warnings.some((warning) => warning.code === "CD_MOVED")).toBe(true);
    expect(result.warnings.some((warning) => warning.severity === "high")).toBe(false);
  });

  it("escapes specifiers, dollar signs, and quoted arguments for ExecStart", () => {
    expect(escapeExecArg("100%")).toBe("100%%");
    expect(escapeExecArg("$HOME")).toBe("$$HOME");
    expect(escapeExecArg("plain-arg")).toBe("plain-arg");
    expect(escapeExecArg("hello world")).toBe('"hello world"');
    expect(escapeExecArg('say "hi"')).toBe('"say \\"hi\\""');
    expect(escapeExecArg("")).toBe('""');

    const result = expectOk(
      generateSystemdUnit(
        `node /opt/café/app.js --label "Grüße von Café" --rate 50% --path "$HOME/data" --empty ""`,
        { ...DEFAULT_OPTIONS, serviceName: "unicode-app", user: "app" },
      ),
    );

    expect(result.data).toContain('--label "Grüße von Café"');
    expect(result.data).toContain("--rate 50%%");
    expect(result.data).toContain("--path $$HOME/data");
    expect(result.data).toContain('--empty ""');
    expect(result.warnings.some((warning) => warning.code === "DOLLAR_ESCAPED")).toBe(true);
  });

  it("warns about root, literal secrets, PATH lookup, and ProtectHome conflicts", () => {
    const result = expectOk(
      generateSystemdUnit(
        `sudo DB_PASSWORD=hunter2 node /home/deploy/app/server.js --mode "a; b"`,
        {
          ...DEFAULT_OPTIONS,
          serviceName: "leaky-app",
          workingDirectory: "/home/deploy/app",
        },
      ),
    );

    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("SUDO_REMOVED");
    expect(codes).toContain("ROOT_USER");
    expect(codes).toContain("SECRET_IN_ENVIRONMENT");
    expect(codes).toContain("PATH_LOOKUP");
    expect(codes).toContain("PROTECT_HOME_CONFLICT");
    expect(codes).toContain("READ_WRITE_PATHS");
    expect(result.warnings.find((warning) => warning.code === "ROOT_USER")?.severity).toBe("high");
    expect(result.data).toContain(
      'ExecStart=node /home/deploy/app/server.js --mode "a; b"',
      // quoted semicolon inside an argument is passed through, not treated as shell syntax
    );
  });

  it("validates options and rejects oneshot with Restart=always", () => {
    const oneshot = generateSystemdUnit("node /opt/app/run.js", {
      ...DEFAULT_OPTIONS,
      serviceName: "job",
      serviceType: "oneshot",
      restart: "always",
    });
    expect(oneshot.ok).toBe(false);
    if (!oneshot.ok) expect(oneshot.field).toBe("restart");

    const badName = generateSystemdUnit("node /opt/app/run.js", {
      ...DEFAULT_OPTIONS,
      serviceName: "bad name/with slash",
    });
    expect(badName.ok).toBe(false);
    if (!badName.ok) expect(badName.field).toBe("serviceName");

    const relativeWorkdir = generateSystemdUnit("node /opt/app/run.js", {
      ...DEFAULT_OPTIONS,
      serviceName: "app",
      workingDirectory: "opt/app",
    });
    expect(relativeWorkdir.ok).toBe(false);
    if (!relativeWorkdir.ok) expect(relativeWorkdir.field).toBe("workingDirectory");

    const badMemory = generateSystemdUnit("node /opt/app/run.js", {
      ...DEFAULT_OPTIONS,
      serviceName: "app",
      memoryMax: "lots",
    });
    expect(badMemory.ok).toBe(false);
    if (!badMemory.ok) expect(badMemory.field).toBe("memoryMax");
  });

  it("reports invalid environment lines with the textarea line number", () => {
    const result = generateSystemdUnit("node /opt/app/run.js", {
      ...DEFAULT_OPTIONS,
      serviceName: "app",
      environment: "OK=1\nNOT VALID=2\n",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.line).toBe(2);
      expect(result.error).toContain("Invalid environment variable name");
    }

    const missingEquals = generateSystemdUnit("node /opt/app/run.js", {
      ...DEFAULT_OPTIONS,
      serviceName: "app",
      environment: "OK=1\n\nBROKEN\n",
    });
    expect(missingEquals.ok).toBe(false);
    if (!missingEquals.ok) expect(missingEquals.line).toBe(3);
  });

  it("handles a large multi-line command within the character limit", () => {
    const lines = Array.from({ length: 300 }, (_, index) => `--flag-${index} "value ${index}"`);
    const command = `node /opt/app/server.js \\\n  ${lines.join(" \\\n  ")}`;
    expect(command.length).toBeLessThan(MAX_INPUT_CHARS);

    const result = expectOk(
      generateSystemdUnit(command, { ...DEFAULT_OPTIONS, serviceName: "big-app", user: "app" }),
    );
    expect(result.data).toContain('--flag-0 "value 0"');
    expect(result.data).toContain('--flag-299 "value 299"');
    expect(result.stats.directives).toBeGreaterThan(10);
  });
});
