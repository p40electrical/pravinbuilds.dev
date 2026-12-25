import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import {
  checkCombinedInputBytes,
  fail,
  ok,
  readArguments,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import {
  analyzeCron,
  type CronAnalysis,
  type CronRepeat,
  type GeneratedCron,
  generateCronFromLocalTime,
  MAX_EXPRESSION_LENGTH,
  MAX_RUNS,
  parseLocalTimeInput,
  REPEAT_VALUES,
} from "./logic.ts";

const MAX_INPUT_BYTES = 32_768;

export interface CronExplainerMcpOutput {
  analysis: CronAnalysis | null;
  generated: GeneratedCron | null;
  report: string;
}

function generatedReport(generated: GeneratedCron): string {
  const lines = [
    "Generated cron from local time",
    "==============================",
    `Local time: ${generated.localTime} ${generated.timeZone} (${generated.repeat})`,
    `Cron in ${generated.targetTimeZone}: ${generated.expression}`,
    `Cron in ${generated.timeZone}: ${generated.localExpression}`,
    `Alignment: ${generated.alignment}`,
    `Day shift in ${generated.targetTimeZone}: ${generated.dayShift}`,
  ];
  if (generated.alternatives.length > 0) {
    lines.push("DST seasonal alternatives:");
    for (const alternative of generated.alternatives) {
      lines.push(
        `  ${alternative.label}: ${alternative.expression} (${alternative.targetTime} ${generated.targetTimeZone})`,
      );
    }
  }
  if (generated.warnings.length > 0) {
    lines.push("Warnings:");
    for (const warning of generated.warnings) lines.push(`  - ${warning}`);
  }
  return lines.join("\n");
}

export const toolDefinition: McpToolDefinition<CronExplainerMcpOutput> = {
  name: "cron_timezone_explainer",
  slug: "cron-timezone-explainer",
  description:
    "Explain a standard 5-field cron expression (or macro such as @daily) in plain English, preview upcoming runs in a chosen schedule time zone and compare time zone (default Asia/Kolkata / IST), flag POSIX day-of-month OR day-of-week semantics, skipped spring-forward and repeated fall-back DST wall times, and timezone-shift mistakes. Optionally generate a UTC cron expression from a local wall-clock time and repeat pattern. Does not accept @reboot, 6-field seconds, Quartz L/W/#, or AWS EventBridge year fields.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      expression: {
        type: "string",
        default: "",
        maxLength: MAX_EXPRESSION_LENGTH,
        description:
          "Cron expression with 5 fields (minute hour day-of-month month day-of-week) or a macro (@yearly, @annually, @monthly, @weekly, @daily, @midnight, @hourly). Names JAN-DEC, SUN-SAT, 7 for Sunday, lists, ranges, and steps are supported. Leave empty when only using generator.",
      },
      scheduleTimeZone: {
        type: "string",
        default: "UTC",
        maxLength: 64,
        description: "IANA time zone the scheduler evaluates the expression in. Defaults to UTC.",
      },
      compareTimeZone: {
        type: "string",
        default: "Asia/Kolkata",
        maxLength: 64,
        description:
          "IANA time zone shown beside every run for local-time comparison. Defaults to Asia/Kolkata (IST, UTC+05:30).",
      },
      from: {
        type: "string",
        default: "",
        maxLength: 40,
        description:
          "Optional ISO-8601 start instant such as 2027-03-13T00:00:00Z. Times without a UTC offset are treated as UTC. Defaults to now.",
      },
      runs: {
        type: "integer",
        default: 8,
        minimum: 1,
        maximum: MAX_RUNS,
        description: "Number of upcoming runs to return (1-50). Defaults to 8.",
      },
      generator: {
        type: "object",
        description:
          "Optional local-time-to-cron conversion. Converts a wall-clock time, IANA zone, and repeat pattern into a cron expression in targetTimeZone (UTC by default).",
        properties: {
          localTime: {
            type: "string",
            description: "24-hour local time as HH:MM, for example 02:00 or 14:30.",
          },
          timeZone: {
            type: "string",
            maxLength: 64,
            description: "IANA zone of the local time, for example Asia/Kolkata.",
          },
          repeat: {
            type: "string",
            enum: [...REPEAT_VALUES],
            default: "daily",
            description:
              "Repeat pattern: daily, weekdays (Mon-Fri), or a single weekday such as sunday or monday. Defaults to daily.",
          },
          targetTimeZone: {
            type: "string",
            maxLength: 64,
            default: "UTC",
            description: "IANA zone of the generated cron expression. Defaults to UTC.",
          },
        },
        required: ["localTime", "timeZone"],
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: "Cron Timezone Explainer and UTC Cron Generator",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const argsResult = readArguments(input);
    if (!argsResult.ok) return argsResult;
    const args = argsResult.args;

    const expression = readString(args, "expression", {
      defaultValue: "",
      maxLength: MAX_EXPRESSION_LENGTH,
    });
    if (!expression.ok) return expression;
    const scheduleTimeZone = readString(args, "scheduleTimeZone", {
      defaultValue: "UTC",
      maxLength: 64,
    });
    if (!scheduleTimeZone.ok) return scheduleTimeZone;
    const compareTimeZone = readString(args, "compareTimeZone", {
      defaultValue: "Asia/Kolkata",
      maxLength: 64,
    });
    if (!compareTimeZone.ok) return compareTimeZone;
    const from = readString(args, "from", { defaultValue: "", maxLength: 40 });
    if (!from.ok) return from;
    const runs = readInteger(args, "runs", {
      defaultValue: 8,
      min: 1,
      max: MAX_RUNS,
    });
    if (!runs.ok) return runs;

    let generatorInput: {
      localTime: string;
      timeZone: string;
      repeat: CronRepeat;
      targetTimeZone: string;
    } | null = null;

    if (args.generator !== undefined && args.generator !== null) {
      const genArgs = readArguments(args.generator);
      if (!genArgs.ok) {
        return fail('"generator" must be a JSON object.', { field: "generator" });
      }
      const localTime = readString(genArgs.args, "localTime", {
        required: true,
        maxLength: 5,
      });
      if (!localTime.ok)
        return fail(`generator.${localTime.error}`, { field: "generator.localTime" });
      const timeZone = readString(genArgs.args, "timeZone", {
        required: true,
        maxLength: 64,
      });
      if (!timeZone.ok) return fail(`generator.${timeZone.error}`, { field: "generator.timeZone" });
      const repeat = readString(genArgs.args, "repeat", { defaultValue: "daily", maxLength: 16 });
      if (!repeat.ok) return fail(`generator.${repeat.error}`, { field: "generator.repeat" });
      if (!(REPEAT_VALUES as readonly string[]).includes(repeat.value)) {
        return fail(`"generator.repeat" must be one of: ${REPEAT_VALUES.join(", ")}.`, {
          field: "generator.repeat",
        });
      }
      const targetTimeZone = readString(genArgs.args, "targetTimeZone", {
        defaultValue: "UTC",
        maxLength: 64,
      });
      if (!targetTimeZone.ok) {
        return fail(`generator.${targetTimeZone.error}`, { field: "generator.targetTimeZone" });
      }
      generatorInput = {
        localTime: localTime.value,
        timeZone: timeZone.value,
        repeat: repeat.value as CronRepeat,
        targetTimeZone: targetTimeZone.value,
      };
    }

    const tooLarge = checkCombinedInputBytes(
      [
        { field: "expression", value: expression.value },
        { field: "scheduleTimeZone", value: scheduleTimeZone.value },
        { field: "compareTimeZone", value: compareTimeZone.value },
        { field: "from", value: from.value },
        { field: "generator", value: generatorInput ? JSON.stringify(generatorInput) : "" },
      ],
      MAX_INPUT_BYTES,
    );
    if (tooLarge) return tooLarge;

    const hasExpression = expression.value.trim().length > 0;
    if (!hasExpression && !generatorInput) {
      return fail(
        "Provide a cron expression to explain, a generator object with localTime and timeZone to build a cron expression, or both.",
        { field: "expression" },
      );
    }

    let analysis: CronAnalysis | null = null;
    if (hasExpression) {
      const analyzed = analyzeCron(expression.value, {
        scheduleTimeZone: scheduleTimeZone.value,
        compareTimeZone: compareTimeZone.value,
        from: from.value,
        runs: runs.value,
      });
      if (!analyzed.ok) {
        return fail(analyzed.error, {
          field: analyzed.field,
          column: analyzed.column,
          line: analyzed.line,
        });
      }
      analysis = analyzed;
    }

    let generated: GeneratedCron | null = null;
    if (generatorInput) {
      const parsedTime = parseLocalTimeInput(generatorInput.localTime);
      if (!parsedTime.ok) {
        return fail(parsedTime.error, { field: "generator.localTime" });
      }
      const generatedResult = generateCronFromLocalTime({
        hour: parsedTime.hour,
        minute: parsedTime.minute,
        timeZone: generatorInput.timeZone,
        repeat: generatorInput.repeat,
        targetTimeZone: generatorInput.targetTimeZone,
      });
      if (!generatedResult.ok) {
        return fail(generatedResult.error, {
          field: generatedResult.field ? `generator.${generatedResult.field}` : "generator",
        });
      }
      generated = generatedResult;
    }

    const reports: string[] = [];
    if (analysis) reports.push(analysis.report);
    if (generated) reports.push(generatedReport(generated));

    return ok(
      { analysis, generated, report: reports.join("\n\n") },
      {
        runs: analysis ? analysis.runs.length : 0,
        warnings: analysis ? analysis.warnings.length : 0,
        dstTransitions: analysis ? analysis.dstTransitions.length : 0,
        generated: generated ? 1 : 0,
      },
    );
  },
};
