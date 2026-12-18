/// <reference lib="webworker" />
import { buildReport, type ReportConfig, type ReportResult } from "./logic";

export interface ReportWorkerRequest {
  id: number;
  config: ReportConfig;
  benchmarkText: string;
  diffText: string;
}

export interface ReportWorkerResponse {
  id: number;
  result: ReportResult;
}

self.onmessage = (event: MessageEvent<ReportWorkerRequest>) => {
  const { id, config, benchmarkText, diffText } = event.data;
  const result = buildReport({ config, benchmarkText, diffText });
  const response: ReportWorkerResponse = { id, result };
  self.postMessage(response);
};
