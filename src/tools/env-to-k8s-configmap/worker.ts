/// <reference lib="webworker" />
import { type ConvertOptions, type ConvertResult, convertEnv } from "./logic";

export interface EnvWorkerRequest {
  id: number;
  text: string;
  options: ConvertOptions;
}

export interface EnvWorkerResponse {
  id: number;
  result: ConvertResult;
}

self.onmessage = (event: MessageEvent<EnvWorkerRequest>) => {
  const { id, text, options } = event.data;
  const result = convertEnv(text, options);
  const response: EnvWorkerResponse = { id, result };
  self.postMessage(response);
};
