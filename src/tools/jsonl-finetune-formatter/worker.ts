/// <reference lib="webworker" />
import { type FinetuneOptions, type FinetuneResult, formatFinetuneJsonl } from "./logic";

export interface FinetuneWorkerRequest {
  id: number;
  raw: string;
  options: FinetuneOptions;
}

export interface FinetuneWorkerResponse {
  id: number;
  result: FinetuneResult;
}

self.onmessage = (event: MessageEvent<FinetuneWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = formatFinetuneJsonl(raw, options);
  const response: FinetuneWorkerResponse = { id, result };
  self.postMessage(response);
};
