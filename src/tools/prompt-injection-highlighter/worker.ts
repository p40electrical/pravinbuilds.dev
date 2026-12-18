/// <reference lib="webworker" />
import { buildScanReport, type ScanResult, scanHtml } from "./logic";

export interface PromptInjectionWorkerRequest {
  id: number;
  input: string;
}

export interface PromptInjectionWorkerResponse {
  id: number;
  result: ScanResult;
  report: string;
}

self.onmessage = (event: MessageEvent<PromptInjectionWorkerRequest>) => {
  const { id, input } = event.data;
  const result = scanHtml(input);
  const report = result.ok ? buildScanReport(result) : "";
  const response: PromptInjectionWorkerResponse = { id, result, report };
  self.postMessage(response);
};
