/// <reference lib="webworker" />
import { convertNdjsonToJson, type NdjsonOptions, type NdjsonResult } from "./logic";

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
