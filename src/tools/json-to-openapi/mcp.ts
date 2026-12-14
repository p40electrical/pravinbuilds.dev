import {
  checkInputBytes,
  fail,
  ok,
  readArguments,
  readEnum,
  readInteger,
  readString,
} from "../../lib/mcp-contract.ts";
import type { McpToolDefinition } from "../../lib/mcp-contract.ts";
import { buildSpecText } from "./logic.ts";

const MAX_INPUT_BYTES = 131_072;

export const toolDefinition: McpToolDefinition<string> = {
  name: "json_to_openapi",
  slug: "json-to-openapi",
  description:
    "Infer an OpenAPI 3.1 response schema from one or more JSON response samples and render YAML or JSON. Accepts a single document or newline-delimited samples.",
  exposure: "remote-and-stdio",
  maxInputBytes: MAX_INPUT_BYTES,
  inputSchema: {
    type: "object",
    properties: {
      json: {
        type: "string",
        description:
          "A JSON response body, or multiple bodies separated by newlines, used to infer one merged schema.",
      },
      path: {
        type: "string",
        maxLength: 500,
        description: "Endpoint path, starting with a slash. Use {param} for path parameters.",
      },
      method: {
        type: "string",
        enum: ["get", "post", "put", "patch", "delete", "head", "options"],
        default: "get",
        description: "HTTP method for the documented operation.",
      },
      statusCode: {
        type: "integer",
        default: 200,
        minimum: 100,
        maximum: 599,
        description: "Response status code to document.",
      },
      title: {
        type: "string",
        default: "Generated API",
        maxLength: 200,
        description: "API title in the OpenAPI info block.",
      },
      apiVersion: {
        type: "string",
        default: "1.0.0",
        maxLength: 40,
        description: "API version in the OpenAPI info block.",
      },
      serverUrl: {
        type: "string",
        default: "",
        maxLength: 500,
        description: "Optional server URL for the servers array.",
      },
      outputFormat: {
        type: "string",
        enum: ["yaml", "json"],
        default: "yaml",
        description: "Render the spec as YAML or pretty-printed JSON.",
      },
    },
    required: ["json", "path"],
    additionalProperties: false,
  },
  annotations: {
    title: "Generate OpenAPI 3.1 Spec",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  execute(input) {
    const args = readArguments(input);
    if (!args.ok) return args;

    const json = readString(args.args, "json", { required: true });
    if (!json.ok) return json;

    const tooLarge = checkInputBytes(json.value, MAX_INPUT_BYTES, "json");
    if (tooLarge) return tooLarge;

    const path = readString(args.args, "path", { required: true, maxLength: 500 });
    if (!path.ok) return path;

    const method = readEnum(
      args.args,
      "method",
      ["get", "post", "put", "patch", "delete", "head", "options"] as const,
      "get",
    );
    if (!method.ok) return method;

    const statusCode = readInteger(args.args, "statusCode", {
      defaultValue: 200,
      min: 100,
      max: 599,
    });
    if (!statusCode.ok) return statusCode;

    const title = readString(args.args, "title", {
      defaultValue: "Generated API",
      maxLength: 200,
    });
    if (!title.ok) return title;

    const apiVersion = readString(args.args, "apiVersion", {
      defaultValue: "1.0.0",
      maxLength: 40,
    });
    if (!apiVersion.ok) return apiVersion;

    const serverUrl = readString(args.args, "serverUrl", {
      defaultValue: "",
      maxLength: 500,
    });
    if (!serverUrl.ok) return serverUrl;

    const outputFormat = readEnum(args.args, "outputFormat", ["yaml", "json"] as const, "yaml");
    if (!outputFormat.ok) return outputFormat;

    const result = buildSpecText(json.value, {
      method: method.value,
      path: path.value,
      statusCode: statusCode.value,
      title: title.value,
      apiVersion: apiVersion.value,
      serverUrl: serverUrl.value,
      outputFormat: outputFormat.value,
    });
    if (!result.ok) {
      return fail(result.error, { line: result.line, column: result.column, field: "json" });
    }
    return ok(result.text, { ...result.stats });
  },
};
