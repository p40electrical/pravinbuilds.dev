import {
  checkString,
  type IssueCollector,
  suggestName,
  TOP_LEVEL_KEYS,
  validateConcurrency,
  validateDefaults,
  validateEnv,
  validateOn,
  validatePermissions,
} from "./semantics-context.ts";
import { validateJobs } from "./semantics-jobs.ts";

export interface SemanticCounts {
  jobCount: number;
  stepCount: number;
  eventCount: number;
}

export function validateWorkflowSemantics(
  root: Record<string, unknown>,
  c: IssueCollector,
): SemanticCounts {
  for (const key of Object.keys(root)) {
    if ((TOP_LEVEL_KEYS as readonly string[]).includes(key)) continue;
    const suggestion = suggestName(key, TOP_LEVEL_KEYS);
    c.error(
      "unknown_top_level_key",
      `Unknown top-level key "${key.length > 40 ? `${key.slice(0, 40)}...` : key}".`,
      key,
      suggestion
        ? `Did you mean "${suggestion}"?`
        : `Valid top-level keys: ${TOP_LEVEL_KEYS.join(", ")}.`,
    );
  }

  if (Object.hasOwn(root, "name")) {
    checkString(root.name, "Workflow name", "name", c);
  }
  if (Object.hasOwn(root, "run-name")) {
    checkString(root["run-name"], "run-name", "run-name", c);
  }

  let eventCount = 0;
  if (!Object.hasOwn(root, "on")) {
    c.error(
      "missing_on",
      "Workflow is missing the required on: trigger key.",
      undefined,
      "Add at least one trigger, for example: on: [push, pull_request] or on: workflow_dispatch.",
    );
  } else {
    eventCount = validateOn(root.on, "on", c);
  }

  if (Object.hasOwn(root, "permissions")) {
    validatePermissions(root.permissions, "permissions", c);
  }
  if (Object.hasOwn(root, "env")) {
    validateEnv(root.env, "env", c, "Workflow");
  }
  if (Object.hasOwn(root, "defaults")) {
    validateDefaults(root.defaults, "defaults", c);
  }
  if (Object.hasOwn(root, "concurrency")) {
    validateConcurrency(root.concurrency, "concurrency", c);
  }

  let jobsResult: { jobCount: number; stepCount: number } = { jobCount: 0, stepCount: 0 };
  if (!Object.hasOwn(root, "jobs")) {
    c.error(
      "missing_jobs",
      "Workflow is missing the required jobs: key.",
      undefined,
      "Add a jobs mapping with at least one job that defines runs-on and steps.",
    );
  } else {
    jobsResult = validateJobs(root.jobs, "jobs", c);
  }

  return {
    jobCount: jobsResult.jobCount,
    stepCount: jobsResult.stepCount,
    eventCount,
  };
}
