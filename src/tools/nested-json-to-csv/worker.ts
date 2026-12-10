/// <reference lib="webworker" />
import { type FlattenOptions, type FlattenResult, flattenJsonToCsv } from "./logic";

export interface NestedJsonWorkerRequest {
  id: number;
  raw: string;
  options: FlattenOptions;
}

export interface NestedJsonWorkerResponse {
  id: number;
  result: FlattenResult;
}

self.onmessage = (event: MessageEvent<NestedJsonWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = flattenJsonToCsv(raw, options);
  const response: NestedJsonWorkerResponse = { id, result };
  self.postMessage(response);
};
