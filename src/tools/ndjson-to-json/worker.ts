/// <reference lib="webworker" />
import { type NdjsonOptions, type NdjsonResult, convertNdjsonToJson } from "./logic";

export interface NdjsonWorkerRequest {
  id: number;
  raw: string;
  options: NdjsonOptions;
}

export interface NdjsonWorkerResponse {
  id: number;
  result: NdjsonResult;
}

self.onmessage = (event: MessageEvent<NdjsonWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = convertNdjsonToJson(raw, options);
  const response: NdjsonWorkerResponse = { id, result };
  self.postMessage(response);
};
