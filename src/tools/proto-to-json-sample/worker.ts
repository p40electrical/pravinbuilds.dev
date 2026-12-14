/// <reference lib="webworker" />
import { generateProtoSampleJson, type ProtoToJsonOptions, type ProtoToJsonResult } from "./logic";

export interface ProtoWorkerRequest {
  id: number;
  raw: string;
  options: ProtoToJsonOptions;
}

export interface ProtoWorkerResponse {
  id: number;
  result: ProtoToJsonResult;
}

self.onmessage = (event: MessageEvent<ProtoWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = generateProtoSampleJson(raw, options);
  const response: ProtoWorkerResponse = { id, result };
  self.postMessage(response);
};
