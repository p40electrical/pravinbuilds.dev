import type { ToolMeta } from "@/lib/tools-loader";

export const meta: ToolMeta = {
  slug: "docker-run-to-compose",
  name: "Docker Run to Compose Converter",
  category: "developer",
  tagline:
    "Turn docker run commands into a clean Compose Spec file — ports, volumes, env vars, health checks, and multiple services parsed in your browser.",
  description:
    "Convert docker run commands into a clean docker-compose.yml with ports, volumes, env vars, and health checks. Runs locally in your browser tab.",
  keywords: [
    "convert docker run to docker compose yaml",
    "docker run to docker-compose converter",
    "docker run to compose online",
    "docker compose yaml generator",
    "docker compose version obsolete warning",
    "docker run flags to compose",
    "migrate docker run to compose production",
    "docker run long syntax volumes",
  ],
  relatedSlugs: ["curl-to-javascript-fetch", "har-to-curl", "yaml-frontmatter-to-json"],
  execution: "local",
  privacyNote:
    "The docker run commands you paste, including environment values and volume paths, are parsed in this browser tab; no command is uploaded, logged, or sent to a registry.",
  howItWorks: [
    "Paste one or more docker run commands, including multi-line commands joined with backslash continuations, or click Load Example.",
    "The parser maps flags onto Compose Spec keys: -p to ports, -v/--mount to volumes, -e/--env-file to environment/env_file, --restart, --network, health checks, logging, limits, and more. Multiple commands become multiple services.",
    "Unsupported flags and Compose gotchas are listed as notes. Copy the YAML, switch to long volume syntax or the legacy version key, share it through a compressed URL hash, or paste it into docker-compose.yml.",
  ],
  faqs: [
    {
      question: "How do I convert a docker run command into docker-compose.yml?",
      answer:
        "Paste the docker run command into the converter and copy the generated YAML into docker-compose.yml. Each flag maps to a Compose Spec key: -p becomes ports, -v or --mount becomes volumes, -e becomes environment, --name becomes container_name plus the service name, and --restart becomes restart. Multiple docker run commands in one paste become separate services in the same file.",
    },
    {
      question: "Why is there no version key at the top of the generated Compose file?",
      answer:
        'Compose v2 and the Compose Specification ignore the top-level version key, and newer Compose releases warn that the attribute is obsolete. The converter omits it by default. Turn on the Legacy version key option only for Compose v1 or a tool that still expects version: "3.8".',
    },
    {
      question: "How are -p, -v, -e, and --restart mapped to Compose keys?",
      answer:
        '-p 127.0.0.1:8080:3000 becomes a quoted ports entry, -v ./uploads:/app/uploads stays a bind mount, -v cache:/data becomes a named volume declared under top-level volumes, and -e KEY=value becomes an environment list entry. -e KEY without a value becomes a pass-through environment entry. --restart unless-stopped becomes restart: "unless-stopped"; on-failure:5 is kept as-is.',
    },
    {
      question: "What happens to --network, relative bind paths, and dollar signs?",
      answer:
        "Custom networks become external: true top-level networks because docker run never creates networks, while host, none, and container: modes become network_mode. Relative bind paths resolve from the folder that contains the compose file. Dollar signs are kept as Compose variable interpolation, so Compose reads them from the shell or .env at up time; write $$ for a literal dollar sign.",
    },
    {
      question: "Does the converter upload commands or environment secrets?",
      answer:
        "No. Parsing and YAML generation run in the browser tab, so pasted commands, passwords in -e flags, and volume paths are never sent to a server. The generated YAML still contains any literal environment values you passed, so keep that file out of public repositories and move secrets to env_file or .env.",
    },
  ],
  datePublished: "2026-12-21",
  supportsEmbed: true,
};
