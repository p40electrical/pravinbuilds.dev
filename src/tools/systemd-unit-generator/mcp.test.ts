import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("systemd-unit-generator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "systemd-unit-generator")).toEqual([]);
  });

  it("generates a hardened unit file", async () => {
    const result = await toolDefinition.execute({
      command: "NODE_ENV=production node /opt/app/server.js --port 3000",
      serviceName: "app",
      user: "deploy",
      workingDirectory: "/opt/app",
      serviceType: "simple",
      restart: "on-failure",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const output = result.data as {
        unitFile: string;
        unitPath: string;
        warnings: Array<{ code: string }>;
      };
      expect(output.unitPath).toBe("/etc/systemd/system/app.service");
      expect(output.unitFile).toContain("ExecStart=node /opt/app/server.js --port 3000");
      expect(output.unitFile).toContain("Environment=NODE_ENV=production");
      expect(output.unitFile).toContain("NoNewPrivileges=true");
      expect(output.warnings.map((warning) => warning.code)).toContain("PATH_LOOKUP");
    }
  });

  it("rejects shell chaining and invalid option values", async () => {
    const chained = await toolDefinition.execute({
      command: "node server.js && echo done",
    });
    expect(chained.ok).toBe(false);
    if (!chained.ok) {
      expect(chained.code).toBe("invalid_input");
      expect(chained.column).toBe(16);
    }

    const badRestart = await toolDefinition.execute({
      command: "node /opt/app/server.js",
      restart: "sometimes",
    });
    expect(badRestart.ok).toBe(false);
    if (!badRestart.ok) expect(badRestart.field).toBe("restart");
  });

  it("rejects commands over the byte cap", async () => {
    const result = await toolDefinition.execute({
      command: `node /opt/app/server.js ${"x".repeat(toolDefinition.maxInputBytes + 1)}`,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
