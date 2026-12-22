/// <reference lib="webworker" />
import { parseSitemapToCsv, type SitemapOptions, type SitemapResult } from "./logic";

export interface SitemapWorkerRequest {
  id: number;
  raw: string;
  options: SitemapOptions;
}

export interface SitemapWorkerResponse {
  id: number;
  result: SitemapResult;
}

self.onmessage = (event: MessageEvent<SitemapWorkerRequest>) => {
  const { id, raw, options } = event.data;
  const result = parseSitemapToCsv(raw, options);
  const response: SitemapWorkerResponse = { id, result };
  self.postMessage(response);
};
