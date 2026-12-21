/// <reference lib="webworker" />
import {
  convertPostmortemsToEvalJsonl,
  type EvalConverterOptions,
  type EvalConvertResult,
} from "./logic";

export interface PostmortemWorkerRequest {
  id: number;
  raw: string;
  options: EvalConverterOptions;
}

export interface PostmortemWorkerResponse {
  id: number;
  result: EvalConvertResult;
}

self.onmessage = (event: MessageEvent<PostmortemWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = convertPostmortemsToEvalJsonl(raw, options);
  const response: PostmortemWorkerResponse = { id, result };
  self.postMessage(response);
};
