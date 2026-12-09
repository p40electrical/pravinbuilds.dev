import {
  type DiffOptions,
  type DiffResult,
  type ParseFailure,
  diffJson,
  parseJsonDocument,
} from "./logic";

interface DiffRequest {
  id: number;
  left: string;
  right: string;
  options: DiffOptions;
}

interface DiffResponse {
  id: number;
  result?: DiffResult;
  leftError?: ParseFailure;
  rightError?: ParseFailure;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<DiffRequest>) => void) | null;
  postMessage: (message: DiffResponse) => void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event: MessageEvent<DiffRequest>) => {
  const { id, left, right, options } = event.data;
  const parsedLeft = parseJsonDocument(left, "Response A");
  const parsedRight = parseJsonDocument(right, "Response B");

  if (!parsedLeft.ok || !parsedRight.ok) {
    scope.postMessage({
      id,
      ...(parsedLeft.ok ? {} : { leftError: parsedLeft }),
      ...(parsedRight.ok ? {} : { rightError: parsedRight }),
    });
    return;
  }

  scope.postMessage({
    id,
    result: diffJson(parsedLeft.value, parsedRight.value, options),
  });
};
