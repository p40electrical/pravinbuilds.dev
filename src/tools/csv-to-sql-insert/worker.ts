/// <reference lib="webworker" />
import { type ConvertOptions, type ConvertResult, convertCsv } from "./logic";

export interface CsvWorkerRequest {
  id: number;
  text: string;
  options: ConvertOptions;
}

export interface CsvWorkerResponse {
  id: number;
  result: ConvertResult;
}

self.onmessage = (event: MessageEvent<CsvWorkerRequest>) => {
  const { id, text, options } = event.data;
  const result = convertCsv(text, options);
  const response: CsvWorkerResponse = { id, result };
  self.postMessage(response);
};
