import { describe, expect, it } from "vitest";
import { convertDockerRunToCompose, DEFAULT_OPTIONS, MAX_INPUT_CHARS, SAMPLE_INPUT } from "./logic";

describe("docker-run-to-compose logic", () => {
  it("converts the multi-command sample into a Compose Spec file without a version key", () => {
    const res = convertDockerRunToCompose(SAMPLE_INPUT);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.startsWith("services:\n")).toBe(true);
    expect(res.data).not.toContain("version:");
    expect(res.data).toContain("  inventory-api:\n");
    expect(res.data).toContain("  inventory-db:\n");
    expect(res.data).toContain('image: "inventory-api:2.4.1"');
    expect(res.data).toContain('container_name: "inventory-api"');
    expect(res.data).toContain('restart: "unless-stopped"');
    expect(res.data).toContain('- "127.0.0.1:8080:3000"');
    expect(res.data).toContain('- "NODE_ENV=production"');
    expect(res.data).toContain('- "./uploads:/app/uploads"');
    expect(res.data).toContain('- "inventory-cache:/app/.cache"');
    expect(res.data).toContain('test:\n        - "CMD-SHELL"');
    expect(res.data).toContain('- "curl -fsS http://localhost:3000/health || exit 1"');
    expect(res.data).toContain('interval: "30s"');
    expect(res.data).toContain("retries: 3");
    expect(res.data).toContain('driver: "json-file"');
    expect(res.data).toContain('max-size: "10m"');
    expect(res.data).toContain('mem_limit: "512m"');
    expect(res.data).toContain("cpus: 1.5");
    expect(res.data).toContain("volumes:\n  inventory-cache: {}\n  inventory-db: {}\n");

    expect(res.stats.services).toBe(2);
    expect(res.stats.namedVolumes).toBe(2);
    expect(res.notes.some((note) => note.includes("Relative bind paths resolve"))).toBe(true);
  });

  it("adds the legacy version key only when requested", () => {
    const res = convertDockerRunToCompose("docker run nginx:1.27-alpine", {
      ...DEFAULT_OPTIONS,
      includeVersion: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatch(/^# Top-level version is obsolete/);
    expect(res.data).toContain('version: "3.8"');
    expect(res.data).toContain('  nginx:\n    image: "nginx:1.27-alpine"');
  });

  it("emits long volume syntax when requested", () => {
    const res = convertDockerRunToCompose(
      "docker run -v ./site:/usr/share/nginx/html:ro -v cache:/app/.cache:nocopy nginx:1.27",
      { ...DEFAULT_OPTIONS, longVolumes: true },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain(
      '      - type: "bind"\n        source: "./site"\n        target: "/usr/share/nginx/html"\n        read_only: true',
    );
    expect(res.data).toContain(
      '      - type: "volume"\n        source: "cache"\n        target: "/app/.cache"\n        volume:\n          nocopy: true',
    );
    expect(res.data).toContain("volumes:\n  cache: {}");
  });

  it("maps common flags, short clusters, env pass-through, and command arguments", () => {
    const res = convertDockerRunToCompose(
      `docker run -itd --name web --restart on-failure:5 -p8080:80 -e FOO=bar -e FOO=baz -e PASSTHRU -e EMPTY= --cap-add NET_ADMIN --read-only -m 256m --cpus 0.5 --pids-limit 100 --shm-size 64m --init --ulimit nofile=1024:2048 -u 1000:1000 -w /app nginx:1.27-alpine -g "daemon off;"`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain('ports:\n      - "8080:80"');
    expect(res.data).toContain(
      'environment:\n      - "FOO=baz"\n      - "PASSTHRU"\n      - "EMPTY="',
    );
    expect(res.data).toContain('restart: "on-failure:5"');
    expect(res.data).toContain("stdin_open: true");
    expect(res.data).toContain("tty: true");
    expect(res.data).toContain("read_only: true");
    expect(res.data).toContain("init: true");
    expect(res.data).toContain('mem_limit: "256m"');
    expect(res.data).toContain("cpus: 0.5");
    expect(res.data).toContain("pids_limit: 100");
    expect(res.data).toContain('shm_size: "64m"');
    expect(res.data).toContain("ulimits:\n      nofile:\n        soft: 1024\n        hard: 2048");
    expect(res.data).toContain('cap_add:\n      - "NET_ADMIN"');
    expect(res.data).toContain('user: "1000:1000"');
    expect(res.data).toContain('working_dir: "/app"');
    expect(res.data).toContain('command:\n      - "-g"\n      - "daemon off;"');
  });

  it("derives service names from images with registries, ports, tags, and digests", () => {
    const res = convertDockerRunToCompose(
      "docker run ghcr.io/acme/inventory-api:2.4.1@sha256:abcdef\n docker run registry.local:5000/team/worker:latest\n docker run myapp",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.services).toBe(3);
    expect(res.data).toContain("  inventory-api:\n");
    expect(res.data).toContain("  worker:\n");
    expect(res.data).toContain("  myapp:\n");
  });

  it("handles duplicate derived names and rejects duplicate container names", () => {
    const derived = convertDockerRunToCompose("docker run nginx:1.27\ndocker run nginx:1.26");
    expect(derived.ok).toBe(true);
    if (derived.ok) {
      expect(derived.data).toContain("  nginx:\n");
      expect(derived.data).toContain("  nginx-2:\n");
    }

    const duplicate = convertDockerRunToCompose(
      "docker run --name app nginx\ndocker run --name app redis",
    );
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error).toContain("Duplicate container name");
  });

  it("maps --mount, --tmpfs, --device, --label, and extra hosts", () => {
    const res = convertDockerRunToCompose(
      `docker run --mount type=bind,source=./site,target=/usr/share/nginx/html,readonly --mount type=tmpfs,destination=/tmp --tmpfs /run:rw,size=64m -v /anonymous --device /dev/snd:/dev/snd -l "com.example.team=platform" --add-host db:172.20.0.2 --dns 1.1.1.1 nginx:1.27`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain('- "./site:/usr/share/nginx/html:ro"');
    expect(res.data).toContain('tmpfs:\n      - "/tmp"\n      - "/run:rw,size=64m"');
    expect(res.data).toContain(
      'volumes:\n      - "./site:/usr/share/nginx/html:ro"\n      - "/anonymous"',
    );
    expect(res.data).toContain('devices:\n      - "/dev/snd:/dev/snd"');
    expect(res.data).toContain('labels:\n      - "com.example.team=platform"');
    expect(res.data).toContain('extra_hosts:\n      - "db:172.20.0.2"');
    expect(res.data).toContain('dns:\n      - "1.1.1.1"');
  });

  it("maps Windows bind paths and keeps anonymous volumes", () => {
    const res = convertDockerRunToCompose(
      "docker run -v C:\\Users\\ada\\site:/usr/share/nginx/html:ro -v /var/cache nginx:1.27",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain('- "C:\\\\Users\\\\ada\\\\site:/usr/share/nginx/html:ro"');
    expect(res.data).toContain('- "/var/cache"');
    expect(res.data).not.toMatch(/\nvolumes:\n/);
  });

  it("maps network modes, external networks, and aliases", () => {
    const host = convertDockerRunToCompose("docker run --network host --network-alias api nginx");
    expect(host.ok).toBe(true);
    if (host.ok) {
      expect(host.data).toContain('network_mode: "host"');
      expect(host.data).not.toContain("alias");
      expect(host.notes.join(" ")).toContain("Network aliases need a user-defined network");
    }

    const custom = convertDockerRunToCompose(
      "docker run --network backend --network-alias api --network-alias web nginx",
    );
    expect(custom.ok).toBe(true);
    if (custom.ok) {
      expect(custom.data).toContain(
        'networks:\n      backend:\n        aliases:\n          - "api"\n          - "web"',
      );
      expect(custom.data).toContain("networks:\n  backend:\n    external: true");
      expect(custom.notes.join(" ")).toContain("docker network create backend");
    }

    const conflict = convertDockerRunToCompose("docker run --network host --network backend nginx");
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.error).toContain("cannot be combined");
  });

  it("maps GPU flags, health options, logging, pull policy, and ulimits", () => {
    const res = convertDockerRunToCompose(
      `docker run --gpus all --health-interval 15s --no-healthcheck --log-opt max-file=3 --pull always --ulimit nproc=4096 --stop-timeout 30 --stop-signal SIGINT --platform linux/amd64 --runtime runc --init --gpus device=0,1 nginx:1.27`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain("healthcheck:\n      disable: true");
    expect(res.data).toContain('logging:\n      options:\n        max-file: "3"');
    expect(res.data).toContain('pull_policy: "always"');
    expect(res.data).toContain("ulimits:\n      nproc: 4096");
    expect(res.data).toContain('stop_grace_period: "30s"');
    expect(res.data).toContain('stop_signal: "SIGINT"');
    expect(res.data).toContain('platform: "linux/amd64"');
    expect(res.data).toContain('runtime: "runc"');
    expect(res.data).toContain('device_ids:\n                - "0"\n                - "1"');
    expect(res.data).toContain('capabilities:\n                - "gpu"');
  });

  it("supports sudo, shell prompts, docker container run, podman, and ignores skipped lines", () => {
    const res = convertDockerRunToCompose(
      `# convert these
$ sudo docker container run --name one nginx:1.27
docker network create backend
podman run --name two redis:7-alpine`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.services).toBe(2);
    expect(res.data).toContain("  one:\n");
    expect(res.data).toContain("  two:\n");
    expect(res.notes[0]).toContain("Line 3: skipped a command");
  });

  it("keeps dollar values and explains Compose interpolation", () => {
    const res = convertDockerRunToCompose(
      `docker run -e PASSWORD='p$ss' -e API_URL="http://localhost:\${PORT}" nginx`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain('- "PASSWORD=p$ss"');
    expect(res.data).toContain('- "API_URL=http://localhost:${PORT}"');
    expect(res.notes.join(" ")).toContain("Compose variable interpolation");
  });

  it("preserves Unicode values, quotes, and env-file references", () => {
    const res = convertDockerRunToCompose(
      `docker run --env-file ./.env.production -e "GREETING=नमस्ते 🚀" -e 'JSON={"name":"café"}' -l "owner=équipe" --entrypoint /docker-entrypoint.sh nginx`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toContain('- "./.env.production"');
    expect(res.data).toContain('- "GREETING=नमस्ते 🚀"');
    expect(res.data).toContain('- "JSON={\\"name\\":\\"café\\"}"');
    expect(res.data).toContain('- "owner=équipe"');
    expect(res.data).toContain('entrypoint:\n      - "/docker-entrypoint.sh"');
    expect(res.notes.join(" ")).toContain("env_file");
  });

  it("reports empty input, missing docker run, missing images, and unterminated quotes", () => {
    const empty = convertDockerRunToCompose("   \n  ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("Input is empty");

    const noRun = convertDockerRunToCompose("docker ps -a");
    expect(noRun.ok).toBe(false);
    if (!noRun.ok) expect(noRun.error).toContain("No `docker run` command found");

    const noImage = convertDockerRunToCompose("docker run --name app -d");
    expect(noImage.ok).toBe(false);
    if (!noImage.ok) expect(noImage.error).toContain("No image specified");

    const quote = convertDockerRunToCompose('docker run --name "app nginx');
    expect(quote.ok).toBe(false);
    if (!quote.ok) {
      expect(quote.error).toContain("Unterminated double quote");
      expect(quote.line).toBe(1);
      expect(quote.column).toBeGreaterThan(1);
    }
  });

  it("reports malformed flag values with deterministic line numbers", () => {
    const afterImage = convertDockerRunToCompose("docker run nginx --restart always");
    expect(afterImage.ok).toBe(true);
    if (afterImage.ok) {
      // "--restart" after the image is part of the command, not a flag.
      expect(afterImage.data).toContain('command:\n      - "--restart"\n      - "always"');
    }

    const port = convertDockerRunToCompose("docker run -p notaport nginx");
    expect(port.ok).toBe(false);
    if (!port.ok) {
      expect(port.error).toContain("Invalid -p value");
      expect(port.line).toBe(1);
    }

    const restart = convertDockerRunToCompose("docker run --restart sometimes nginx");
    expect(restart.ok).toBe(false);
    if (!restart.ok) expect(restart.error).toContain("Invalid --restart value");

    const missingValue = convertDockerRunToCompose("docker run --name");
    expect(missingValue.ok).toBe(false);
    if (!missingValue.ok) expect(missingValue.error).toContain("Missing value for `--name`");

    const multiline = convertDockerRunToCompose("docker run -d \\\n  nginx \\\n  --memory nope");
    expect(multiline.ok).toBe(true);

    const lineFive = convertDockerRunToCompose(
      "docker run -d \\\n  --name app \\\n  -e A=1 \\\n  -e B=2 \\\n  --memory nope \\\n  nginx",
    );
    expect(lineFive.ok).toBe(false);
    if (!lineFive.ok) {
      expect(lineFive.line).toBe(5);
      expect(lineFive.error).toContain("Invalid --memory value");
    }
  });

  it("rejects shell-variable images and invalid volume names", () => {
    const variable = convertDockerRunToCompose("docker run -e A=1 $IMAGE");
    expect(variable.ok).toBe(false);
    if (!variable.ok) expect(variable.error).toContain("shell variable");

    const volume = convertDockerRunToCompose("docker run -v Bad Name:/data nginx");
    expect(volume.ok).toBe(false);
    if (!volume.ok) expect(volume.error).toContain("Invalid -v value");

    const named = convertDockerRunToCompose("docker run -v cache/name:/data nginx");
    expect(named.ok).toBe(false);
    if (!named.ok) expect(named.error).toContain("Invalid named volume");
  });

  it("handles large payloads up to the character limit and rejects oversize input", () => {
    const value = "x".repeat(20_000);
    const large = convertDockerRunToCompose(`docker run -e BIG=${value} nginx`);
    expect(large.ok).toBe(true);
    if (large.ok) expect(large.data.length).toBeGreaterThan(20_000);

    const manyCommands = Array.from(
      { length: 200 },
      (_, i) => `docker run --name app${i} nginx`,
    ).join("\n");
    const many = convertDockerRunToCompose(manyCommands);
    expect(many.ok).toBe(true);
    if (many.ok) expect(many.stats.services).toBe(200);

    const oversize = convertDockerRunToCompose("x".repeat(MAX_INPUT_CHARS + 1));
    expect(oversize.ok).toBe(false);
    if (!oversize.ok) expect(oversize.error).toContain("character limit");
  });
});
