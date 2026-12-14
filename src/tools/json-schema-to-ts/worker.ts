/// <reference lib="webworker" />
import {
  convertJsonSchemaToTs,
  type JsonSchemaToTsOptions,
  type JsonSchemaToTsResult,
} from "./logic";

export interface JsonSchemaWorkerRequest {
  id: number;
  raw: string;
  options: JsonSchemaToTsOptions;
}

export interface JsonSchemaWorkerResponse {
  id: number;
  result: JsonSchemaToTsResult;
}

self.onmessage = (event: MessageEvent<JsonSchemaWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = convertJsonSchemaToTs(raw, options);
  const response: JsonSchemaWorkerResponse = { id, result };
  self.postMessage(response);
};
