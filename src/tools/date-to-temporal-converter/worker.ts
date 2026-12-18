/// <reference lib="webworker" />
import { type ConversionResult, type ConverterOptions, convertDateToTemporal } from "./logic";

export interface TemporalWorkerRequest {
  id: number;
  input: string;
  options: ConverterOptions;
}

export interface TemporalWorkerResponse {
  id: number;
  result: ConversionResult;
}

self.onmessage = (event: MessageEvent<TemporalWorkerRequest>) => {
  const { id, input, options } = event.data;
  const result = convertDateToTemporal(input, options);
  const response: TemporalWorkerResponse = { id, result };
  self.postMessage(response);
};
