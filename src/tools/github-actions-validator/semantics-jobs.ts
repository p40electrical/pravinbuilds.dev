import {
  checkExpressions,
  checkString,
  describeType,
  type IssueCollector,
  isRecord,
  isScalar,
  joinKey,
  KNOWN_RUNNER_LABELS,
  RETIRED_RUNNER_LABELS,
  SELF_HOSTED_BASE_LABELS,
  suggestName,
  truncate,
  validateConcurrency,
  validateContinueOnError,
  validateDefaults,
  validateEnv,
  validatePermissions,
  validateShell,
  validateTimeout,
} from "./semantics-context.ts";

export const JOB_KEYS = [
  "name",
  "permissions",
  "needs",
  "if",
  "runs-on",
  "environment",
  "concurrency",
  "outputs",
  "env",
  "defaults",
  "steps",
  "timeout-minutes",
  "continue-on-error",
  "container",
  "services",
  "strategy",
  "uses",
  "with",
  "secrets",
] as const;

const STEP_KEYS = [
  "id",
  "if",
  "name",
  "uses",
  "run",
  "shell",
  "with",
  "env",
  "continue-on-error",
  "timeout-minutes",
  "working-directory",
] as const;

const STEP_ID_RE = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const JOB_ID_RE = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

export interface JobCounts {
  jobCount: number;
  stepCount: number;
}

function validateIf(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "boolean") return;
  if (typeof value !== "string") {
    c.error(
      "if_type",
      `if must be an expression string or boolean, got ${describeType(value)}.`,
      path,
      "Example: if: github.event_name == 'pull_request' or if: ${{ !cancelled() }}",
    );
    return;
  }
  if (value.trim() === "") {
    c.error(
      "if_empty",
      "if expression is empty.",
      path,
      "Remove the if key or provide a condition such as github.ref == 'refs/heads/main'.",
    );
    return;
  }
  checkExpressions(value, path, c);
  if (/\bsecrets\s*(?:\.|\[)/.test(value)) {
    c.warn(
      "secrets_in_if",
      "The if condition references the secrets context directly, which GitHub Actions does not allow.",
      path,
      "Map the secret to an env variable at step level (env: MY_TOKEN: ${{ secrets.TOKEN }}) and test env.MY_TOKEN in a step-level if instead.",
    );
  }
}

function validateWith(value: unknown, path: string, c: IssueCollector, label: string): void {
  if (!isRecord(value)) {
    c.error(
      "with_type",
      `${label} with must be a mapping of input names to values, got ${describeType(value)}.`,
      path,
      "Example: with:\\n  node-version: 22",
    );
    return;
  }
  for (const [name, raw] of Object.entries(value)) {
    const p = joinKey(path, name);
    if (!isScalar(raw)) {
      c.error(
        "with_value_type",
        `${label} input "${truncate(name, 40)}" must be a string, number, boolean, or null, got ${describeType(raw)}.`,
        p,
        "Pass structured input as a JSON string (for example: ${{ toJSON(matrix) }}) rather than a nested mapping.",
      );
      continue;
    }
    if (typeof raw === "string") checkExpressions(raw, p, c);
  }
}

function checkExpressionsAllowed(
  value: string,
  path: string,
  c: IssueCollector,
  label: string,
): void {
  if (value.includes("${{")) {
    c.error(
      "uses_expression",
      `${label} cannot contain ${{}} expressions; GitHub Actions requires a literal reference.`,
      path,
      "Pin a concrete version such as actions/checkout@v4.",
    );
  }
}

function validateStepUses(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value !== "string" || value.trim() === "") {
    c.error(
      "uses_type",
      "uses must be a non-empty action reference string.",
      path,
      "Examples: actions/checkout@v4 or ./local-action",
    );
    return;
  }
  const ref = value.trim();
  if (ref.includes("${{")) {
    checkExpressionsAllowed(ref, path, c, "uses");
    return;
  }
  if (ref.startsWith("docker://")) {
    if (ref.length <= "docker://".length) {
      c.error(
        "docker_image_empty",
        "docker:// reference is missing an image name.",
        path,
        "Example: docker://alpine:3.20",
      );
    }
    return;
  }
  if (ref.startsWith("./")) {
    if (ref.length <= 2) {
      c.error(
        "local_action_path_empty",
        "Local action path is empty after './'.",
        path,
        "Example: ./.github/actions/build",
      );
    }
    return;
  }
  if (ref.startsWith("../") || ref.startsWith("/")) {
    c.error(
      "uses_invalid_path",
      `Action path "${truncate(ref, 50)}" must be relative to the repository root or a remote owner/repo@ref reference.`,
      path,
      "Local actions start with ./ (for example ./.github/actions/build); remote actions look like actions/checkout@v4.",
    );
    return;
  }
  const atIndex = ref.lastIndexOf("@");
  if (atIndex === -1) {
    c.error(
      "uses_missing_ref",
      `Action reference "${truncate(ref, 60)}" is missing a version after @.`,
      path,
      "Pin a version such as actions/checkout@v4 or a full commit SHA.",
    );
    return;
  }
  const target = ref.slice(0, atIndex);
  const version = ref.slice(atIndex + 1);
  if (target === "" || version === "") {
    c.error(
      "uses_invalid_ref",
      `Action reference "${truncate(ref, 60)}" must look like owner/repo@ref or owner/repo/path@ref.`,
      path,
      "Example: actions/setup-node@v4",
    );
    return;
  }
  const segments = target.split("/");
  if (
    segments.length < 2 ||
    segments[0] === "" ||
    segments[1] === "" ||
    target.startsWith("/") ||
    target.endsWith("/") ||
    target.includes("//")
  ) {
    c.error(
      "uses_invalid_repo",
      `Action target "${truncate(target, 50)}" is not a valid owner/repo reference.`,
      path,
      "Use owner/repo or owner/repo/subdir, for example actions/checkout@v4.",
    );
    return;
  }
  if (/\s/.test(target) || /\s/.test(version)) {
    c.error("uses_whitespace", "Action references cannot contain spaces.", path);
    return;
  }
  if (
    version === "main" ||
    version === "master" ||
    version === "HEAD" ||
    version === "latest" ||
    version === "canary"
  ) {
    c.warn(
      "uses_unpinned_branch",
      `Action "${truncate(target, 50)}" is pinned to the mutable ref "@${version}".`,
      path,
      "Pin a release tag (for example @v4) or a full 40-character commit SHA; a force-pushed or compromised branch changes what runs in your workflow.",
    );
  }
}

function validateReusableWorkflowUses(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value !== "string" || value.trim() === "") {
    c.error(
      "reusable_uses_type",
      "uses must be a non-empty reusable workflow reference.",
      path,
      "Example: octo-org/example-repo/.github/workflows/ci.yml@main or ./.github/workflows/ci.yml",
    );
    return;
  }
  const ref = value.trim();
  if (ref.includes("${{")) {
    checkExpressionsAllowed(ref, path, c, "uses");
    return;
  }
  if (ref.startsWith("./")) {
    const prefix = "./.github/workflows/";
    const rest = ref.slice(prefix.length);
    const validLocal =
      ref.startsWith(prefix) &&
      rest.length > 0 &&
      !rest.includes("/") &&
      (rest.endsWith(".yml") || rest.endsWith(".yaml")) &&
      rest.length > (rest.endsWith(".yml") ? 4 : 5);
    if (!validLocal) {
      c.error(
        "reusable_uses_invalid_local",
        `Local reusable workflow reference "${truncate(ref, 60)}" is not valid.`,
        path,
        "Local reusable workflows must look like ./.github/workflows/deploy.yml.",
      );
    }
    return;
  }
  if (ref.startsWith("../") || ref.startsWith("/")) {
    c.error(
      "reusable_uses_invalid_path",
      `Reusable workflow path "${truncate(ref, 60)}" must start with ./.github/workflows/ or be owner/repo/.github/workflows/file.yml@ref.`,
      path,
    );
    return;
  }
  const atIndex = ref.lastIndexOf("@");
  if (atIndex === -1) {
    c.error(
      "reusable_uses_missing_ref",
      "Reusable workflow reference is missing a ref after @.",
      path,
      "Use owner/repo/.github/workflows/file.yml@ref, or ./.github/workflows/file.yml for a workflow in this repository.",
    );
    return;
  }
  const target = ref.slice(0, atIndex);
  const version = ref.slice(atIndex + 1);
  if (version === "") {
    c.error(
      "reusable_uses_empty_ref",
      "Reusable workflow reference has an empty ref after @.",
      path,
      "Pin a branch, tag, or commit SHA, for example @v1 or @main.",
    );
    return;
  }
  const segments = target.split("/");
  const validTarget =
    segments.length >= 5 &&
    segments[0] !== "" &&
    segments[1] !== "" &&
    segments[2] === ".github" &&
    segments[3] === "workflows" &&
    !target.includes("//") &&
    !/\s/.test(target) &&
    segments.length === 5 &&
    (segments[4].endsWith(".yml") || segments[4].endsWith(".yaml")) &&
    segments[4].length > (segments[4].endsWith(".yml") ? 4 : 5);
  if (!validTarget) {
    c.error(
      "reusable_uses_invalid_target",
      `Reusable workflow target "${truncate(target, 60)}" must look like owner/repo/.github/workflows/file.yml.`,
      path,
      "Example: octo-org/example-repo/.github/workflows/ci.yml@main",
    );
  }
}

function checkRunnerLabel(label: string, path: string, c: IssueCollector): void {
  const trimmed = label.trim();
  if (trimmed === "") {
    c.error(
      "empty_runner_label",
      "Runner label is empty.",
      path,
      "Use a label such as ubuntu-latest or a self-hosted label.",
    );
    return;
  }
  if (trimmed.includes("${{")) {
    checkExpressions(trimmed, path, c);
    return;
  }
  const lower = trimmed.toLowerCase();
  if (RETIRED_RUNNER_LABELS.has(lower)) {
    c.warn(
      "retired_runner_label",
      `Runner label "${truncate(trimmed, 30)}" is a retired GitHub-hosted image.`,
      path,
      "Use a current label such as ubuntu-latest, ubuntu-24.04, ubuntu-22.04, windows-latest, windows-2025, or macos-latest.",
    );
    return;
  }
  if (KNOWN_RUNNER_LABELS.has(lower)) return;
  if (SELF_HOSTED_BASE_LABELS.has(lower)) return;
  c.warn(
    "unknown_runner_label",
    `Runner label "${truncate(trimmed, 40)}" is not a known GitHub-hosted runner image.`,
    path,
    "If this is a self-hosted runner label, you can ignore this warning; otherwise use a current label like ubuntu-latest.",
  );
}

function validateRunnerLabels(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "string") {
    checkRunnerLabel(value, path, c);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      c.error(
        "runs_on_empty",
        "runs-on list is empty.",
        path,
        "Provide at least one runner label such as ubuntu-latest.",
      );
      return;
    }
    const seen = new Set<string>();
    value.forEach((item, index) => {
      const p = `${path}[${index}]`;
      if (typeof item !== "string") {
        c.error(
          "runs_on_item_type",
          `runs-on entries must be strings, got ${describeType(item)}.`,
          p,
          "Example: runs-on: [self-hosted, linux, x64]",
        );
        return;
      }
      if (seen.has(item)) {
        c.warn("duplicate_runner_label", `Runner label "${truncate(item, 40)}" is repeated.`, p);
      }
      seen.add(item);
      checkRunnerLabel(item, p, c);
    });
    return;
  }
  if (isRecord(value)) {
    const allowed = ["group", "labels"];
    for (const key of Object.keys(value)) {
      if (allowed.includes(key)) continue;
      const suggestion = suggestName(key, allowed);
      c.error(
        "unknown_runs_on_key",
        `Unknown key "${truncate(key, 40)}" under runs-on.`,
        joinKey(path, key),
        suggestion ? `Did you mean "${suggestion}"?` : "runs-on mappings support group and labels.",
      );
    }
    if (!Object.hasOwn(value, "group") && !Object.hasOwn(value, "labels")) {
      c.error(
        "runs_on_mapping_empty",
        "runs-on mapping must define group or labels.",
        path,
        "Example: runs-on:\\n  group: ubuntu-runners\\n  labels: [self-hosted, linux]",
      );
    }
    if (Object.hasOwn(value, "group")) {
      const group = value.group;
      if (typeof group !== "string" || group.trim() === "") {
        c.error(
          "runs_on_group_type",
          "runs-on.group must be a non-empty runner group name string.",
          joinKey(path, "group"),
        );
      } else {
        checkExpressions(group, joinKey(path, "group"), c);
      }
    }
    if (Object.hasOwn(value, "labels")) {
      const labels = value.labels;
      if (typeof labels === "string") {
        checkRunnerLabel(labels, joinKey(path, "labels"), c);
      } else {
        validateRunnerLabels(labels, joinKey(path, "labels"), c);
      }
    }
    return;
  }
  c.error(
    "runs_on_type",
    `runs-on must be a runner label, a list of labels, or a mapping with group/labels, got ${describeType(value)}.`,
    path,
    "Example: runs-on: ubuntu-latest",
  );
}

function validateEnvironment(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "string") {
    if (value.trim() === "") {
      c.error("environment_empty", "environment name is empty.", path);
    } else {
      checkExpressions(value, path, c);
    }
    return;
  }
  if (!isRecord(value)) {
    c.error(
      "environment_type",
      `environment must be a name string or a mapping with name and optional url, got ${describeType(value)}.`,
      path,
      "Example: environment:\\n  name: production\\n  url: https://example.com",
    );
    return;
  }
  const allowed = ["name", "url"];
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue;
    const suggestion = suggestName(key, allowed);
    c.error(
      "unknown_environment_key",
      `Unknown key "${truncate(key, 40)}" under environment.`,
      joinKey(path, key),
      suggestion ? `Did you mean "${suggestion}"?` : "environment supports name and url.",
    );
  }
  if (!Object.hasOwn(value, "name")) {
    c.error(
      "environment_missing_name",
      "environment mapping is missing the required name key.",
      path,
      "Example: environment: production",
    );
  } else if (typeof value.name !== "string" || value.name.trim() === "") {
    c.error(
      "environment_name_type",
      "environment.name must be a non-empty string.",
      joinKey(path, "name"),
    );
  } else {
    checkExpressions(value.name, joinKey(path, "name"), c);
  }
  if (Object.hasOwn(value, "url")) {
    const url = value.url;
    if (typeof url !== "string" || url.trim() === "") {
      c.error(
        "environment_url_type",
        "environment.url must be a string URL or expression.",
        joinKey(path, "url"),
        "Example: url: ${{ steps.deploy.outputs.url }}",
      );
    } else {
      checkExpressions(url, joinKey(path, "url"), c);
    }
  }
}

function validateContainer(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "string") {
    if (value.trim() === "") {
      c.error("container_empty", "container image is empty.", path, "Example: container: node:22");
    } else {
      checkExpressions(value, path, c);
    }
    return;
  }
  if (!isRecord(value)) {
    c.error(
      "container_type",
      `Container definition must be an image string or a mapping with image, got ${describeType(value)}.`,
      path,
      "Example: container:\\n  image: node:22\\n  options: --cpus 2",
    );
    return;
  }
  const allowed = ["image", "credentials", "env", "ports", "volumes", "options"];
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue;
    const suggestion = suggestName(key, allowed);
    c.error(
      "unknown_container_key",
      `Unknown key "${truncate(key, 40)}" under ${path.includes("services.") ? "services" : "container"}.`,
      joinKey(path, key),
      suggestion ? `Did you mean "${suggestion}"?` : `Container keys: ${allowed.join(", ")}.`,
    );
  }
  if (!Object.hasOwn(value, "image")) {
    c.error(
      "container_missing_image",
      "Container mapping is missing the required image key.",
      path,
      "Add image: node:22 (or another image reference).",
    );
  } else if (typeof value.image !== "string" || value.image.trim() === "") {
    c.error(
      "container_image_type",
      "container.image must be a non-empty image name string.",
      joinKey(path, "image"),
    );
  } else {
    checkExpressions(value.image, joinKey(path, "image"), c);
  }
  if (Object.hasOwn(value, "env")) {
    validateEnv(value.env, joinKey(path, "env"), c, "Container");
  }
  if (Object.hasOwn(value, "credentials")) {
    const creds = value.credentials;
    const p = joinKey(path, "credentials");
    if (!isRecord(creds)) {
      c.error(
        "container_credentials_type",
        "container.credentials must be a mapping with username and password.",
        p,
      );
    } else {
      for (const key of Object.keys(creds)) {
        if (key !== "username" && key !== "password") {
          c.error(
            "unknown_container_credentials_key",
            `Unknown key "${truncate(key, 40)}" under container.credentials.`,
            joinKey(p, key),
            "container.credentials supports username and password.",
          );
        }
      }
      if (!Object.hasOwn(creds, "username") || !Object.hasOwn(creds, "password")) {
        c.error(
          "container_credentials_incomplete",
          "container.credentials requires both username and password.",
          p,
        );
      }
    }
  }
  if (Object.hasOwn(value, "ports")) {
    const ports = value.ports;
    const p = joinKey(path, "ports");
    if (!Array.isArray(ports)) {
      c.error("container_ports_type", "container.ports must be a list of port mappings.", p);
    } else {
      ports.forEach((port, index) => {
        if (typeof port !== "string" && typeof port !== "number") {
          c.error(
            "container_port_type",
            "Each container port must be a string or number (for example 8080:80).",
            `${p}[${index}]`,
          );
        }
      });
    }
  }
  if (Object.hasOwn(value, "volumes")) {
    const volumes = value.volumes;
    const p = joinKey(path, "volumes");
    if (!Array.isArray(volumes)) {
      c.error(
        "container_volumes_type",
        "container.volumes must be a list of volume strings.",
        p,
        "Example: volumes: [/data:/data]",
      );
    } else {
      volumes.forEach((volume, index) => {
        if (typeof volume !== "string" || volume.trim() === "") {
          c.error(
            "container_volume_type",
            "Each container volume must be a non-empty string.",
            `${p}[${index}]`,
          );
        }
      });
    }
  }
  if (Object.hasOwn(value, "options")) {
    const options = value.options;
    if (typeof options !== "string") {
      c.error(
        "container_options_type",
        "container.options must be a string of docker create options.",
        joinKey(path, "options"),
      );
    }
  }
}

function validateMatrix(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "string") {
    checkExpressions(value, path, c);
    return;
  }
  if (!isRecord(value)) {
    c.error(
      "matrix_type",
      `strategy.matrix must be a mapping of matrix vectors or an expression, got ${describeType(value)}.`,
      path,
      "Example: matrix:\\n  node: [20, 22]\\n  os: [ubuntu-latest]",
    );
    return;
  }
  const keys = Object.keys(value);
  if (keys.length === 0) {
    c.error(
      "matrix_empty",
      "strategy.matrix has no vectors or include entries.",
      path,
      "Add at least one list such as node: [20, 22], or remove strategy.matrix.",
    );
    return;
  }
  let combinations = 1;
  let hasVector = false;
  for (const key of keys) {
    const p = joinKey(path, key);
    const raw = value[key];
    if (key === "include" || key === "exclude") {
      if (!Array.isArray(raw)) {
        c.error(
          "matrix_entry_list_type",
          `matrix.${key} must be a list of mappings.`,
          p,
          `Example: ${key}:\\n  - node: 22\\n    experimental: true`,
        );
      } else {
        raw.forEach((entry, index) => {
          if (!isRecord(entry)) {
            c.error(
              "matrix_entry_type",
              `Each matrix.${key} entry must be a mapping of variable names to values.`,
              `${p}[${index}]`,
            );
          }
        });
      }
      continue;
    }
    if (typeof raw === "string" && raw.includes("${{")) {
      checkExpressions(raw, p, c);
      continue;
    }
    if (!Array.isArray(raw)) {
      c.error(
        "matrix_vector_type",
        `matrix.${truncate(key, 40)} must be a list of values, got ${describeType(raw)}.`,
        p,
        `Example: ${key}: [value1, value2]`,
      );
      continue;
    }
    if (raw.length === 0) {
      c.error(
        "matrix_empty_vector",
        `matrix.${truncate(key, 40)} is an empty list; GitHub Actions cannot expand an empty matrix vector.`,
        p,
        "Add at least one value or remove the vector.",
      );
      continue;
    }
    hasVector = true;
    if (raw.length > 1 && combinations <= 256) {
      combinations *= raw.length;
    }
  }
  if (hasVector && combinations > 256) {
    c.warn(
      "matrix_too_large",
      `Matrix expands to at least ${combinations} job combinations; GitHub Actions limits a workflow run to 256 jobs.`,
      path,
      "Reduce the matrix vectors, use max-parallel, or split the workflow.",
    );
  }
}

function validateStrategy(value: unknown, path: string, c: IssueCollector): void {
  if (!isRecord(value)) {
    c.error(
      "strategy_type",
      `strategy must be a mapping with matrix, fail-fast, or max-parallel, got ${describeType(value)}.`,
      path,
      "Example: strategy:\\n  matrix:\\n    node: [20, 22]",
    );
    return;
  }
  const allowed = ["matrix", "fail-fast", "max-parallel"];
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue;
    const suggestion = suggestName(key, allowed);
    c.error(
      "unknown_strategy_key",
      `Unknown key "${truncate(key, 40)}" under strategy.`,
      joinKey(path, key),
      suggestion
        ? `Did you mean "${suggestion}"?`
        : "strategy supports matrix, fail-fast, and max-parallel.",
    );
  }
  if (Object.hasOwn(value, "fail-fast")) {
    const failFast = value["fail-fast"];
    const p = joinKey(path, "fail-fast");
    if (typeof failFast !== "boolean") {
      if (typeof failFast === "string" && failFast.includes("${{")) {
        checkExpressions(failFast, p, c);
      } else {
        c.error("fail_fast_type", "strategy.fail-fast must be true, false, or an expression.", p);
      }
    }
  }
  if (Object.hasOwn(value, "max-parallel")) {
    const maxParallel = value["max-parallel"];
    const p = joinKey(path, "max-parallel");
    if (typeof maxParallel === "number") {
      if (!Number.isInteger(maxParallel) || maxParallel <= 0) {
        c.error(
          "max_parallel_invalid",
          "strategy.max-parallel must be a positive integer.",
          p,
          "Use a whole number such as 2 or 4.",
        );
      }
    } else if (typeof maxParallel === "string" && maxParallel.includes("${{")) {
      checkExpressions(maxParallel, p, c);
    } else {
      c.error(
        "max_parallel_type",
        "strategy.max-parallel must be a positive integer or an expression.",
        p,
      );
    }
  }
  if (Object.hasOwn(value, "matrix")) {
    validateMatrix(value.matrix, joinKey(path, "matrix"), c);
  }
}

function validateOutputs(value: unknown, path: string, c: IssueCollector): void {
  if (!isRecord(value)) {
    c.error(
      "outputs_type",
      `outputs must be a mapping of output names to values, got ${describeType(value)}.`,
      path,
      "Example: outputs:\\n  version: ${{ steps.version.outputs.value }}",
    );
    return;
  }
  for (const [name, raw] of Object.entries(value)) {
    const p = joinKey(path, name);
    if (typeof raw !== "string") {
      c.error(
        "output_value_type",
        `Output "${truncate(name, 40)}" must be a string, got ${describeType(raw)}.`,
        p,
        "Use an expression such as ${{ steps.build.outputs.version }} or quote the value.",
      );
      continue;
    }
    checkExpressions(raw, p, c);
  }
}

function validateNeedsField(value: unknown, path: string, c: IssueCollector): void {
  if (typeof value === "string") {
    if (value.trim() === "") {
      c.error("needs_empty", "needs job name cannot be empty.", path, "Example: needs: build");
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      c.warn(
        "needs_empty_list",
        "needs is an empty list; remove it unless a matrix expression generates the list.",
        path,
      );
      return;
    }
    value.forEach((item, index) => {
      if (typeof item !== "string" || item.trim() === "") {
        c.error(
          "needs_item_type",
          "Each needs entry must be a non-empty job ID string.",
          `${path}[${index}]`,
        );
      }
    });
    return;
  }
  c.error(
    "needs_type",
    `needs must be a job ID string or a list of job IDs, got ${describeType(value)}.`,
    path,
    "Example: needs: build or needs: [lint, test]",
  );
}

function validateSteps(steps: unknown, path: string, c: IssueCollector, counts: JobCounts): void {
  if (!Array.isArray(steps)) {
    c.error(
      "steps_type",
      `steps must be a list of step mappings, got ${describeType(steps)}.`,
      path,
      "Example: steps:\\n  - uses: actions/checkout@v4\\n  - run: npm test",
    );
    return;
  }
  if (steps.length === 0) {
    c.error(
      "steps_empty",
      "steps is empty; a job needs at least one step.",
      path,
      "Add a step such as - uses: actions/checkout@v4 or - run: echo hello.",
    );
    return;
  }
  const seenIds = new Map<string, number>();
  steps.forEach((step, index) => {
    counts.stepCount += 1;
    const p = `${path}[${index}]`;
    if (!isRecord(step)) {
      c.error(
        "step_type",
        `Step must be a mapping with uses or run, got ${describeType(step)}.`,
        p,
        "Example: - uses: actions/checkout@v4 or - run: npm test",
      );
      return;
    }
    for (const key of Object.keys(step)) {
      if ((STEP_KEYS as readonly string[]).includes(key)) continue;
      const suggestion = suggestName(key, STEP_KEYS);
      c.error(
        "unknown_step_key",
        `Unknown step key "${truncate(key, 40)}".`,
        joinKey(p, key),
        suggestion ? `Did you mean "${suggestion}"?` : `Valid step keys: ${STEP_KEYS.join(", ")}.`,
      );
    }
    const hasUses = Object.hasOwn(step, "uses") && step.uses !== null;
    const hasRun = Object.hasOwn(step, "run") && step.run !== null;
    if (hasUses && hasRun) {
      c.error(
        "step_uses_and_run",
        "Step cannot set both uses and run.",
        p,
        "Use uses for an action (actions/checkout@v4) or run for a shell command, not both in one step.",
      );
    } else if (!hasUses && !hasRun) {
      c.error(
        "step_missing_action",
        "Step must define either uses (an action) or run (a shell command).",
        p,
        "Add - uses: actions/checkout@v4 or - run: npm test.",
      );
    }
    if (hasUses) validateStepUses(step.uses, joinKey(p, "uses"), c);
    if (hasRun) {
      const runPath = joinKey(p, "run");
      if (typeof step.run !== "string") {
        c.error(
          "step_run_type",
          `Step run must be a string command or block scalar, got ${describeType(step.run)}.`,
          runPath,
          "Use a block scalar for multi-line commands: run: | followed by indented lines.",
        );
      } else if (step.run.trim() === "") {
        c.error(
          "step_run_empty",
          "Step run is empty.",
          runPath,
          "Add the command to run or remove the step.",
        );
      } else {
        checkExpressions(step.run, runPath, c);
      }
    }
    if (Object.hasOwn(step, "id")) {
      const id = step.id;
      const idPath = joinKey(p, "id");
      if (typeof id !== "string" || !STEP_ID_RE.test(id)) {
        c.error(
          "invalid_step_id",
          `Step id "${truncate(String(id), 40)}" must start with a letter or underscore and contain only letters, digits, underscores, and hyphens.`,
          idPath,
          "Example: id: build_image (referenced later as steps.build_image.outputs.*).",
        );
      } else {
        const firstIndex = seenIds.get(id);
        if (firstIndex !== undefined) {
          c.error(
            "duplicate_step_id",
            `Step id "${truncate(id, 40)}" is already used by step ${firstIndex} in this job.`,
            idPath,
            "Step ids must be unique within a job; rename one or merge the steps that share outputs.",
          );
        } else {
          seenIds.set(id, index);
        }
      }
    }
    if (Object.hasOwn(step, "name")) {
      checkString(step.name, "Step name", joinKey(p, "name"), c);
    }
    if (Object.hasOwn(step, "if")) {
      validateIf(step.if, joinKey(p, "if"), c);
    }
    if (Object.hasOwn(step, "with")) {
      validateWith(step.with, joinKey(p, "with"), c, "Step");
    }
    if (Object.hasOwn(step, "env")) {
      validateEnv(step.env, joinKey(p, "env"), c, "Step");
    }
    if (Object.hasOwn(step, "timeout-minutes")) {
      validateTimeout(
        step["timeout-minutes"],
        joinKey(p, "timeout-minutes"),
        c,
        "Step timeout-minutes",
      );
    }
    if (Object.hasOwn(step, "continue-on-error")) {
      validateContinueOnError(step["continue-on-error"], joinKey(p, "continue-on-error"), c);
    }
    if (Object.hasOwn(step, "shell")) {
      if (!hasRun) {
        c.error(
          "step_shell_without_run",
          "The shell key is only valid on steps that use run.",
          joinKey(p, "shell"),
          "Remove shell, or replace uses with a run command.",
        );
      } else {
        validateShell(step.shell, joinKey(p, "shell"), c, "Step shell");
      }
    }
    if (Object.hasOwn(step, "working-directory")) {
      const wd = step["working-directory"];
      const wdPath = joinKey(p, "working-directory");
      if (!hasRun) {
        c.error(
          "working_directory_without_run",
          "The working-directory key is only valid on steps that use run.",
          wdPath,
        );
      } else if (typeof wd !== "string" || wd.trim() === "") {
        c.error(
          "working_directory_type",
          "working-directory must be a non-empty path string.",
          wdPath,
        );
      } else {
        checkExpressions(wd, wdPath, c);
      }
    }
  });
}

function validateServices(value: unknown, path: string, c: IssueCollector): void {
  if (!isRecord(value)) {
    c.error(
      "services_type",
      `services must be a mapping of service IDs to container definitions, got ${describeType(value)}.`,
      path,
      "Example: services:\\n  postgres:\\n    image: postgres:16",
    );
    return;
  }
  for (const [id, service] of Object.entries(value)) {
    const p = joinKey(path, id);
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(id)) {
      c.error(
        "invalid_service_id",
        `Service ID "${truncate(id, 40)}" must start with a letter or underscore and contain only letters, digits, underscores, and hyphens.`,
        p,
      );
    }
    validateContainer(service, p, c);
  }
}

function validateJob(
  jobId: string,
  job: unknown,
  path: string,
  c: IssueCollector,
  counts: JobCounts,
): void {
  if (!isRecord(job)) {
    c.error(
      "job_type",
      `Job "${truncate(jobId, 40)}" must be a mapping with runs-on and steps, got ${describeType(job)}.`,
      path,
      "Example:\\njobs:\\n  build:\\n    runs-on: ubuntu-latest\\n    steps:\\n      - uses: actions/checkout@v4",
    );
    return;
  }
  for (const key of Object.keys(job)) {
    if ((JOB_KEYS as readonly string[]).includes(key)) continue;
    const suggestion = suggestName(key, JOB_KEYS);
    c.error(
      "unknown_job_key",
      `Unknown key "${truncate(key, 40)}" in job "${truncate(jobId, 40)}".`,
      joinKey(path, key),
      suggestion ? `Did you mean "${suggestion}"?` : `Valid job keys: ${JOB_KEYS.join(", ")}.`,
    );
  }

  if (Object.hasOwn(job, "name")) {
    checkString(job.name, "Job name", joinKey(path, "name"), c);
  }
  if (Object.hasOwn(job, "permissions")) {
    validatePermissions(job.permissions, joinKey(path, "permissions"), c);
  }
  if (Object.hasOwn(job, "needs")) {
    validateNeedsField(job.needs, joinKey(path, "needs"), c);
  }
  if (Object.hasOwn(job, "if")) {
    validateIf(job.if, joinKey(path, "if"), c);
  }
  if (Object.hasOwn(job, "env")) {
    validateEnv(job.env, joinKey(path, "env"), c, "Job");
  }
  if (Object.hasOwn(job, "defaults")) {
    validateDefaults(job.defaults, joinKey(path, "defaults"), c);
  }
  if (Object.hasOwn(job, "timeout-minutes")) {
    validateTimeout(
      job["timeout-minutes"],
      joinKey(path, "timeout-minutes"),
      c,
      "Job timeout-minutes",
    );
  }
  if (Object.hasOwn(job, "continue-on-error")) {
    validateContinueOnError(job["continue-on-error"], joinKey(path, "continue-on-error"), c);
  }
  if (Object.hasOwn(job, "concurrency")) {
    validateConcurrency(job.concurrency, joinKey(path, "concurrency"), c);
  }
  if (Object.hasOwn(job, "environment")) {
    validateEnvironment(job.environment, joinKey(path, "environment"), c);
  }
  if (Object.hasOwn(job, "container")) {
    validateContainer(job.container, joinKey(path, "container"), c);
  }
  if (Object.hasOwn(job, "services")) {
    validateServices(job.services, joinKey(path, "services"), c);
  }
  if (Object.hasOwn(job, "outputs")) {
    validateOutputs(job.outputs, joinKey(path, "outputs"), c);
  }
  if (Object.hasOwn(job, "strategy")) {
    validateStrategy(job.strategy, joinKey(path, "strategy"), c);
  }

  const hasUses = Object.hasOwn(job, "uses") && job.uses !== null;
  if (hasUses) {
    validateReusableWorkflowUses(job.uses, joinKey(path, "uses"), c);
    if (Object.hasOwn(job, "runs-on")) {
      c.error(
        "job_uses_and_runs_on",
        `Reusable workflow job "${truncate(jobId, 40)}" cannot also set runs-on.`,
        joinKey(path, "runs-on"),
        "Remove runs-on and steps: a reusable workflow job only calls another workflow with uses, with, and secrets.",
      );
    }
    if (Object.hasOwn(job, "steps")) {
      c.error(
        "job_uses_and_steps",
        `Reusable workflow job "${truncate(jobId, 40)}" cannot also define steps.`,
        joinKey(path, "steps"),
        "Remove steps and runs-on; put them in the called workflow instead.",
      );
    }
    if (Object.hasOwn(job, "with")) {
      validateWith(job.with, joinKey(path, "with"), c, "Reusable workflow");
    }
    if (Object.hasOwn(job, "secrets")) {
      const secrets = job.secrets;
      const sp = joinKey(path, "secrets");
      if (secrets === "inherit") {
        // Valid: pass all caller secrets to the reusable workflow.
      } else if (isRecord(secrets)) {
        for (const [name, raw] of Object.entries(secrets)) {
          const p = joinKey(sp, name);
          if (typeof raw !== "string") {
            c.error(
              "job_secret_type",
              `Reusable workflow secret "${truncate(name, 40)}" must be a string reference.`,
              p,
              "Example: NPM_TOKEN: ${{ secrets.NPM_TOKEN }}",
            );
          } else {
            checkExpressions(raw, p, c);
          }
        }
      } else {
        c.error(
          "job_secrets_type",
          `secrets on a reusable workflow job must be "inherit" or a mapping of secret names, got ${describeType(secrets)}.`,
          sp,
          "Example: secrets: inherit",
        );
      }
    }
    return;
  }

  if (Object.hasOwn(job, "with")) {
    c.error(
      "job_with_without_uses",
      "The with key is only valid on reusable workflow jobs that define uses.",
      joinKey(path, "with"),
      "Pass environment variables to steps with env instead, or use uses: to call a reusable workflow.",
    );
  }
  if (Object.hasOwn(job, "secrets")) {
    c.error(
      "job_secrets_without_uses",
      "The secrets key is only valid on reusable workflow jobs that define uses.",
      joinKey(path, "secrets"),
      "Reference secrets directly in steps as ${{ secrets.NAME }} instead.",
    );
  }
  if (!Object.hasOwn(job, "runs-on")) {
    c.error(
      "missing_runs_on",
      `Job "${truncate(jobId, 40)}" is missing runs-on.`,
      path,
      "Add runs-on: ubuntu-latest (or a self-hosted runner label), or use uses: to call a reusable workflow.",
    );
  } else {
    validateRunnerLabels(job["runs-on"], joinKey(path, "runs-on"), c);
  }
  if (!Object.hasOwn(job, "steps")) {
    c.error(
      "missing_steps",
      `Job "${truncate(jobId, 40)}" is missing steps.`,
      path,
      "Add a steps list with at least one - uses: or - run: entry, or use uses: for a reusable workflow.",
    );
  } else {
    validateSteps(job.steps, joinKey(path, "steps"), c, counts);
  }
}

function collectNeeds(jobId: string, job: unknown, c: IssueCollector): string[] {
  if (!isRecord(job) || !Object.hasOwn(job, "needs")) return [];
  const value = job.needs;
  const deps: string[] = [];
  const pushDep = (raw: unknown): void => {
    if (typeof raw !== "string" || raw.trim() === "") return;
    const dep = raw.trim();
    if (dep === jobId) {
      c.error(
        "needs_self",
        `Job "${truncate(jobId, 40)}" lists itself in needs.`,
        joinKey(`jobs.${jobId}`, "needs"),
        "Remove the self-reference; a job cannot wait for itself.",
      );
      return;
    }
    if (deps.includes(dep)) {
      c.warn(
        "needs_duplicate",
        `Job "${truncate(jobId, 40)}" lists "${truncate(dep, 40)}" more than once in needs.`,
        joinKey(`jobs.${jobId}`, "needs"),
      );
      return;
    }
    deps.push(dep);
  };
  if (typeof value === "string") pushDep(value);
  else if (Array.isArray(value)) {
    for (const item of value) pushDep(item);
  }
  return deps;
}

function validateNeedsGraph(jobs: Record<string, unknown>, c: IssueCollector): void {
  const jobIds = Object.keys(jobs);
  const jobIdSet = new Set(jobIds);
  const deps = new Map<string, string[]>();
  for (const jobId of jobIds) {
    const rawDeps = collectNeeds(jobId, jobs[jobId], c);
    const validDeps: string[] = [];
    for (const dep of rawDeps) {
      if (!jobIdSet.has(dep)) {
        const suggestion = suggestName(dep, jobIds);
        c.error(
          "unknown_need",
          `Job "${truncate(jobId, 40)}" needs "${truncate(dep, 40)}", but no job with that ID exists.`,
          joinKey(`jobs.${jobId}`, "needs"),
          suggestion
            ? `Did you mean "${suggestion}"?`
            : `Defined jobs: ${jobIds
                .slice(0, 8)
                .map((id) => truncate(id, 24))
                .join(", ")}${jobIds.length > 8 ? ", ..." : ""}.`,
        );
        continue;
      }
      validDeps.push(dep);
    }
    deps.set(jobId, validDeps);
  }

  const dependents = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const jobId of jobIds) {
    dependents.set(jobId, []);
    inDegree.set(jobId, deps.get(jobId)?.length ?? 0);
  }
  for (const jobId of jobIds) {
    for (const dep of deps.get(jobId) ?? []) {
      dependents.get(dep)?.push(jobId);
    }
  }

  const queue: string[] = [];
  for (const jobId of jobIds) {
    if ((inDegree.get(jobId) ?? 0) === 0) queue.push(jobId);
  }
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head++;
    for (const dependent of dependents.get(current) ?? []) {
      const nextDegree = (inDegree.get(dependent) ?? 0) - 1;
      inDegree.set(dependent, nextDegree);
      if (nextDegree === 0) queue.push(dependent);
    }
  }

  const remaining = jobIds.filter((jobId) => (inDegree.get(jobId) ?? 0) > 0);
  if (remaining.length === 0) return;
  const remainingSet = new Set(remaining);
  const reported = new Set<string>();
  for (const start of remaining) {
    if (reported.has(start)) continue;
    const order: string[] = [];
    const indexByNode = new Map<string, number>();
    let current: string | undefined = start;
    while (current !== undefined && remainingSet.has(current) && !indexByNode.has(current)) {
      indexByNode.set(current, order.length);
      order.push(current);
      current = (deps.get(current) ?? []).find((dep) => remainingSet.has(dep));
    }
    for (const node of order) reported.add(node);
    if (current !== undefined && indexByNode.has(current)) {
      const cycleStartIndex = indexByNode.get(current) ?? 0;
      const cycle = order.slice(cycleStartIndex);
      const chain = [...cycle, cycle[0]].map((id) => truncate(id, 30)).join(" -> ");
      const cycleStart = cycle[0];
      c.error(
        "needs_cycle",
        `Circular needs dependency detected: ${chain}.`,
        joinKey(`jobs.${cycleStart}`, "needs"),
        "Remove one of the needs links so jobs form a directed acyclic graph; no job can wait on itself through a chain.",
      );
    }
  }
}

export function validateJobs(value: unknown, path: string, c: IssueCollector): JobCounts {
  const counts: JobCounts = { jobCount: 0, stepCount: 0 };
  if (!isRecord(value)) {
    c.error(
      "jobs_type",
      `jobs must be a mapping of job IDs to job definitions, got ${describeType(value)}.`,
      path,
      "Example:\\njobs:\\n  build:\\n    runs-on: ubuntu-latest\\n    steps:\\n      - uses: actions/checkout@v4",
    );
    return counts;
  }
  const jobIds = Object.keys(value);
  counts.jobCount = jobIds.length;
  if (jobIds.length === 0) {
    c.error(
      "jobs_empty",
      "jobs is empty; a workflow needs at least one job.",
      path,
      "Add a job with runs-on and steps, for example:\\njobs:\\n  build:\\n    runs-on: ubuntu-latest\\n    steps:\\n      - run: echo hello",
    );
    return counts;
  }
  for (const jobId of jobIds) {
    const jobPath = joinKey(path, jobId);
    if (!JOB_ID_RE.test(jobId)) {
      c.error(
        "invalid_job_id",
        `Job ID "${truncate(jobId, 40)}" must start with a letter or underscore and contain only letters, digits, underscores, and hyphens.`,
        jobPath,
        "Rename it to something like build, test, or deploy_prod; job IDs are referenced by needs.",
      );
    }
    validateJob(jobId, value[jobId], jobPath, c, counts);
  }
  validateNeedsGraph(value, c);
  return counts;
}
