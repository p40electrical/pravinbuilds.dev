/// <reference lib="webworker" />
import { type HarParseResult, parseHar } from "./logic";

export interface HarWorkerRequest {
  id: number;
  raw: string;
}

export interface HarWorkerResponse {
  id: number;
  result: HarParseResult;
}

self.onmessage = (event: MessageEvent<HarWorkerRequest>) => {
  const { id, raw } = event.data;
  const result = parseHar(raw);
  const response: HarWorkerResponse = { id, result };
  self.postMessage(response);
};
