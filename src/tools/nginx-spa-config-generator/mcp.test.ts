import { describe, expect, it } from "vitest";
import { validateMcpToolDefinition } from "../../lib/mcp-contract";
import { toolDefinition } from "./mcp";

describe("nginx-spa-config-generator MCP adapter", () => {
  it("declares a valid definition", () => {
    expect(validateMcpToolDefinition(toolDefinition, "nginx-spa-config-generator")).toEqual([]);
    expect(toolDefinition.exposure).toBe("remote-and-stdio");
    expect(toolDefinition.maxInputBytes).toBeLessThanOrEqual(262_144);
  });

  it("generates the full example through the adapter", async () => {
    const result = await toolDefinition.execute({
      serverName: "app.example.com",
      tls: true,
      apiPrefix: "/api/",
      apiUpstream: "http://127.0.0.1:3000",
      wsPath: "/ws/",
      wsUpstream: "http://127.0.0.1:8080",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.files).toHaveLength(4);
      expect(result.data.report).toContain("try_files $uri $uri/ /index.html;");
      expect(result.data.report).toContain("proxy_set_header Connection $connection_upgrade;");
      expect(result.data.locations.length).toBeGreaterThan(3);
      expect(result.stats?.files).toBe(4);
    }
  });

  it("rejects missing, non-string, and injection inputs with field details", async () => {
    const missing = await toolDefinition.execute({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.field).toBe("serverName");

    const nonString = await toolDefinition.execute({ serverName: 42 });
    expect(nonString.ok).toBe(false);
    if (!nonString.ok) expect(nonString.field).toBe("serverName");

    const injected = await toolDefinition.execute({
      serverName: "app.example.com",
      appRoot: "/var/www; return 200",
    });
    expect(injected.ok).toBe(false);
    if (!injected.ok) expect(injected.field).toBe("appRoot");

    const badPort = await toolDefinition.execute({ serverName: "app.example.com", listenPort: 0 });
    expect(badPort.ok).toBe(false);
    if (!badPort.ok) expect(badPort.field).toBe("listenPort");

    const badFlag = await toolDefinition.execute({ serverName: "app.example.com", tls: "yes" });
    expect(badFlag.ok).toBe(false);
    if (!badFlag.ok) expect(badFlag.field).toBe("tls");

    const nullArgs = await toolDefinition.execute(null);
    expect(nullArgs.ok).toBe(false);
  });

  it("rejects input over the byte cap", async () => {
    const result = await toolDefinition.execute({
      serverName: "app.example.com",
      appRoot: `/var/www/${"a".repeat(30_000)}`,
      tlsChainFile: `/etc/${"b".repeat(30_000)}`,
      tlsPrivateFile: `/etc/${"c".repeat(10_000)}`,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("limit");
  });
});
