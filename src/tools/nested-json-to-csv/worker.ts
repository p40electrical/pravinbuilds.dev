/// <reference lib="webworker" />
import {
  type NestedJsonToCsvOptions,
  type NestedJsonToCsvResult,
  convertNestedJsonToCsv,
} from "./logic";

export interface CsvWorkerRequest {
  id: number;
  raw: string;
  options: NestedJsonToCsvOptions;
}

export interface CsvWorkerResponse {
  id: number;
  result: NestedJsonToCsvResult;
}

self.onmessage = (event: MessageEvent<CsvWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = convertNestedJsonToCsv(raw, options);
  const response: CsvWorkerResponse = { id, result };
  self.postMessage(response);
};
