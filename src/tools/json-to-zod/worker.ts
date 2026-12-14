/// <reference lib="webworker" />
import { generateZodSchema, type JsonToZodOptions, type JsonToZodResult } from "./logic";

export interface ZodWorkerRequest {
  id: number;
  raw: string;
  options: JsonToZodOptions;
}

export interface ZodWorkerResponse {
  id: number;
  result: JsonToZodResult;
}

self.onmessage = (event: MessageEvent<ZodWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = generateZodSchema(raw, options);
  const response: ZodWorkerResponse = { id, result };
  self.postMessage(response);
};
