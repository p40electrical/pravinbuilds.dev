import {
  ArrowDownToLine,
  Calculator,
  Download,
  FileText,
  Image as ImageIcon,
  Info,
  Upload,
} from "lucide-react";
import { type ChangeEvent, type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { consumeChainedInput, decodeStateFromHash, encodeStateToHash } from "@/lib/share-state";
import {
  allowedDetails,
  type CompareResponse,
  compareBudgets,
  DEFAULT_TARGET_LONG_EDGE,
  estimateTextTokens,
  GEMINI_RESOLUTION_LABELS,
  GEMINI_RESOLUTIONS,
  type GeminiResolution,
  MODEL_IDS,
  MODEL_LABELS,
  type ModelId,
  type OpenAiDetail,
  SAMPLE_DIMENSIONS,
  SAMPLE_TEXT,
  supportsDetail,
} from "./logic";
import { meta } from "./meta";

const MAX_FILE_BYTES = 30 * 1024 * 1024;
const SHARE_HASH_LIMIT = 12_000;

interface LoadedImage {
  url: string;
  width: number;
  height: number;
  name: string;
  size: number;
}

interface DownsampledImage {
  url: string;
  name: string;
  width: number;
  height: number;
  size: number;
}

interface SharedState {
  w?: string;
  h?: string;
  model?: ModelId;
  detail?: OpenAiDetail;
  geminiResolution?: GeminiResolution;
  text?: string;
  target?: string;
}

function parseDimension(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export default function Tool() {
  const [widthInput, setWidthInput] = useState("");
  const [heightInput, setHeightInput] = useState("");
  const [model, setModel] = useState<ModelId>("claude-high-res");
  const [detail, setDetail] = useState<OpenAiDetail>("auto");
  const [geminiResolution, setGeminiResolution] = useState<GeminiResolution>("high");
  const [text, setText] = useState("");
  const [targetInput, setTargetInput] = useState(String(DEFAULT_TARGET_LONG_EDGE));
  const [error, setError] = useState<string | null>(null);
  const [image, setImage] = useState<LoadedImage | null>(null);
  const [downsampled, setDownsampled] = useState<DownsampledImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const chained = consumeChainedInput(meta.slug);
    if (chained) setText(chained);
    decodeStateFromHash<SharedState>().then((restored) => {
      if (!restored) return;
      if (typeof restored.w === "string") setWidthInput(restored.w);
      if (typeof restored.h === "string") setHeightInput(restored.h);
      if (typeof restored.model === "string" && MODEL_IDS.includes(restored.model as ModelId)) {
        const restoredModel = restored.model as ModelId;
        setModel(restoredModel);
        if (
          typeof restored.detail === "string" &&
          supportsDetail(restoredModel) &&
          allowedDetails(restoredModel).includes(restored.detail as OpenAiDetail)
        ) {
          setDetail(restored.detail as OpenAiDetail);
        }
      }
      if (
        typeof restored.geminiResolution === "string" &&
        GEMINI_RESOLUTIONS.includes(restored.geminiResolution as GeminiResolution)
      ) {
        setGeminiResolution(restored.geminiResolution as GeminiResolution);
      }
      if (typeof restored.text === "string") setText(restored.text);
      if (typeof restored.target === "string") setTargetInput(restored.target);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (image?.url) URL.revokeObjectURL(image.url);
    };
  }, [image]);

  useEffect(() => {
    return () => {
      if (downsampled?.url) URL.revokeObjectURL(downsampled.url);
    };
  }, [downsampled]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !image) return;
    let cancelled = false;
    const source = new Image();
    source.onload = () => {
      if (cancelled) return;
      const maxEdge = 384;
      const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    };
    source.src = image.url;
    return () => {
      cancelled = true;
    };
  }, [image]);

  const comparison: CompareResponse | null = useMemo(() => {
    const width = parseDimension(widthInput);
    const height = parseDimension(heightInput);
    if (width === null || height === null) return null;
    const targetLongEdge = targetInput.trim() === "" ? Number.NaN : Number(targetInput);
    return compareBudgets({
      width,
      height,
      model,
      detail,
      geminiResolution,
      text,
      targetLongEdge,
    });
  }, [widthInput, heightInput, model, detail, geminiResolution, text, targetInput]);

  const data = comparison?.ok ? comparison.data : null;
  const outputText = data?.reportText ?? "";
  const effectiveError = error ?? (comparison && !comparison.ok ? comparison.error : null);
  const estimatedTextTokens = useMemo(() => estimateTextTokens(text), [text]);
  const hasDimensions = parseDimension(widthInput) !== null && parseDimension(heightInput) !== null;
  const detailOptions = allowedDetails(model);

  const sharePayload: SharedState = {
    w: widthInput,
    h: heightInput,
    model,
    detail,
    geminiResolution,
    text,
    target: targetInput,
  };
  const canShare = JSON.stringify(sharePayload).length <= SHARE_HASH_LIMIT;

  const handleModelChange = (next: ModelId) => {
    setModel(next);
    if (supportsDetail(next) && !allowedDetails(next).includes(detail)) {
      setDetail("auto");
    }
    setError(null);
  };

  const clearImageIfMismatch = (nextWidth: string, nextHeight: string) => {
    if (!image) return;
    const w = parseDimension(nextWidth);
    const h = parseDimension(nextHeight);
    if (w !== image.width || h !== image.height) {
      setImage(null);
      setDownsampled(null);
    }
  };

  const handleFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      setError("Choose a PNG, JPEG, WebP, or GIF image file, or enter dimensions manually.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Image is larger than 30 MB. Resize it first or enter dimensions manually.");
      return;
    }
    const url = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      const w = probe.naturalWidth;
      const h = probe.naturalHeight;
      if (!w || !h) {
        URL.revokeObjectURL(url);
        setError("Could not read image dimensions. Enter width and height manually.");
        return;
      }
      setImage({ url, width: w, height: h, name: file.name, size: file.size });
      setWidthInput(String(w));
      setHeightInput(String(h));
      setDownsampled(null);
      setError(null);
    };
    probe.onerror = () => {
      URL.revokeObjectURL(url);
      setError(
        "Could not decode this image in the browser. Choose a PNG, JPEG, or WebP file, or enter dimensions manually.",
      );
    };
    probe.src = url;
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) handleFile(file);
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const handleDownsample = () => {
    if (!image) {
      setError("Upload an image file first, or use Load Example to see the token comparison.");
      return;
    }
    if (!data) {
      setError("Enter valid image dimensions before downsampling.");
      return;
    }
    const nextWidth = data.downsample.width;
    const nextHeight = data.downsample.height;
    setBusy(true);
    setError(null);
    const source = new Image();
    source.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = nextWidth;
      canvas.height = nextHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setBusy(false);
        setError("Canvas is not available in this browser, so the PNG could not be created.");
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, nextWidth, nextHeight);
      canvas.toBlob((blob) => {
        setBusy(false);
        if (!blob) {
          setError("Could not encode the PNG. Try a smaller image or a different browser.");
          return;
        }
        const base = image.name.replace(/\.[^.]+$/, "") || "image";
        setDownsampled({
          url: URL.createObjectURL(blob),
          name: `${base}-${nextWidth}x${nextHeight}.png`,
          width: nextWidth,
          height: nextHeight,
          size: blob.size,
        });
      }, "image/png");
    };
    source.onerror = () => {
      setBusy(false);
      setError("Could not reload the image for downsampling. Choose the file again.");
    };
    source.src = image.url;
  };

  const handleClear = () => {
    setWidthInput("");
    setHeightInput("");
    setModel("claude-high-res");
    setDetail("auto");
    setGeminiResolution("high");
    setText("");
    setTargetInput(String(DEFAULT_TARGET_LONG_EDGE));
    setImage(null);
    setDownsampled(null);
    setError(null);
  };

  return (
    <ToolWorkspace
      slug={meta.slug}
      name={meta.name}
      tagline={meta.tagline}
      execution={meta.execution}
      privacyNote={meta.privacyNote}
      primaryLabel="Calculate tokens"
      outputText={outputText}
      error={effectiveError}
      onRun={() => {
        if (!hasDimensions) {
          setError(
            "Upload an image or enter width and height first, or click Load Example to compare a 1920 × 1080 screenshot.",
          );
          return;
        }
        if (comparison && !comparison.ok) {
          setError(comparison.error);
          return;
        }
        setError(null);
      }}
      onLoadExample={() => {
        setImage(null);
        setDownsampled(null);
        setWidthInput(String(SAMPLE_DIMENSIONS.width));
        setHeightInput(String(SAMPLE_DIMENSIONS.height));
        setModel("claude-high-res");
        setDetail("auto");
        setGeminiResolution("high");
        setText(SAMPLE_TEXT);
        setTargetInput(String(DEFAULT_TARGET_LONG_EDGE));
        setError(null);
      }}
      onClear={handleClear}
      onShareState={
        canShare
          ? async () =>
              encodeStateToHash({
                w: widthInput,
                h: heightInput,
                model,
                detail,
                geminiResolution,
                text,
                target: targetInput,
              })
          : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="font-medium text-ink">Screenshot or image</span>
            <span className="font-mono text-[11px] tabular-nums">
              {image ? formatBytes(image.size) : "local only"}
            </span>
          </div>
          <section
            aria-label="Screenshot upload drop zone"
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-dashed p-3 transition-colors ${
              dragging ? "border-accent bg-accent/5" : "border-border-default bg-canvas"
            }`}
            data-ph-no-capture
          >
            <input
              ref={fileInputRef}
              id="llm-image-file"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleFileInput}
              className="hidden ph-no-capture"
              data-ph-no-capture
            />
            {image ? (
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
                <canvas
                  ref={previewCanvasRef}
                  role="img"
                  aria-label={`Preview of ${image.name}`}
                  className="ph-no-capture h-auto max-h-24 w-auto max-w-full min-w-0 rounded border border-border-default bg-subtle object-contain"
                  data-ph-no-capture
                />
                <div className="min-w-0 flex-1">
                  <p className="break-all text-xs font-medium text-ink">{image.name}</p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                    {image.width} × {image.height} px · {formatBytes(image.size)}
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-2 inline-flex items-center gap-1 rounded border border-border-default bg-surface px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <Upload size={12} strokeWidth={1.75} />
                    Replace image
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex min-w-0 flex-col items-start gap-2">
                <p className="flex items-center gap-1.5 text-xs text-ink">
                  <ImageIcon size={14} strokeWidth={1.75} className="shrink-0 text-accent" />
                  <span className="font-medium">Drop a screenshot here</span>
                </p>
                <p className="text-[11px] leading-relaxed text-ink-muted">
                  PNG, JPEG, WebP, or GIF up to 30 MB. The file stays in this tab and is never
                  uploaded.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border-default bg-surface px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Upload size={14} strokeWidth={1.75} />
                  Choose image
                </button>
              </div>
            )}
          </section>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="llm-image-width" className="text-[11px] font-medium text-ink-muted">
                Width (px)
              </label>
              <input
                id="llm-image-width"
                type="number"
                inputMode="numeric"
                min={1}
                max={65535}
                step={1}
                value={widthInput}
                onChange={(event) => {
                  const value = event.target.value;
                  setWidthInput(value);
                  setError(null);
                  clearImageIfMismatch(value, heightInput);
                }}
                placeholder="1920"
                className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="llm-image-height" className="text-[11px] font-medium text-ink-muted">
                Height (px)
              </label>
              <input
                id="llm-image-height"
                type="number"
                inputMode="numeric"
                min={1}
                max={65535}
                step={1}
                value={heightInput}
                onChange={(event) => {
                  const value = event.target.value;
                  setHeightInput(value);
                  setError(null);
                  clearImageIfMismatch(widthInput, value);
                }}
                placeholder="1080"
                className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
            </div>
          </div>
          {image && (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Editing the dimensions clears the loaded image; upload the file again to export a
              downsample.
            </p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
            <label htmlFor="llm-image-text" className="font-medium text-ink">
              Text to compare (optional)
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              {formatNumber(text.length)} chars · ~{formatNumber(estimatedTextTokens)} tokens
            </span>
          </div>
          <textarea
            id="llm-image-text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            placeholder="Paste the bug report, log, or prompt you would send as text instead of a screenshot..."
            className="ph-no-capture min-h-[150px] w-full min-w-0 resize-y rounded-md border border-border-default bg-canvas p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-ph-no-capture
          />
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Text tokens are a heuristic estimate: about four characters per token for English words,
            one token per CJK character, and one per punctuation mark. It is not a model tokenizer.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3">
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <label htmlFor="llm-image-target" className="text-[11px] font-medium text-ink-muted">
                Downsample long edge (px)
              </label>
              <input
                id="llm-image-target"
                type="number"
                inputMode="numeric"
                min={64}
                max={8000}
                step={1}
                value={targetInput}
                onChange={(event) => {
                  setTargetInput(event.target.value);
                  setError(null);
                }}
                className="ph-no-capture h-9 w-full min-w-0 rounded-md border border-border-default bg-canvas px-2 font-mono text-xs tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-ph-no-capture
              />
            </div>
            <button
              type="button"
              onClick={handleDownsample}
              disabled={busy || !data}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ArrowDownToLine size={14} strokeWidth={1.75} />
              {busy ? "Creating PNG..." : "Downsample to PNG"}
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Default is 1,568 px, Claude's standard long-edge limit. The export keeps the aspect
            ratio and saves a PNG in your browser.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="llm-image-model" className="text-[11px] font-medium text-ink-muted">
              Model
            </label>
            <select
              id="llm-image-model"
              value={model}
              onChange={(event) => handleModelChange(event.target.value as ModelId)}
              className="h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {MODEL_IDS.map((id) => (
                <option key={id} value={id}>
                  {MODEL_LABELS[id]}
                </option>
              ))}
            </select>
          </div>
          {supportsDetail(model) ? (
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="llm-image-detail" className="text-[11px] font-medium text-ink-muted">
                Detail
              </label>
              <select
                id="llm-image-detail"
                value={detail}
                onChange={(event) => {
                  setDetail(event.target.value as OpenAiDetail);
                  setError(null);
                }}
                className="h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {detailOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          ) : model === "gemini-3" ? (
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor="llm-image-gemini" className="text-[11px] font-medium text-ink-muted">
                media_resolution
              </label>
              <select
                id="llm-image-gemini"
                value={geminiResolution}
                onChange={(event) => {
                  setGeminiResolution(event.target.value as GeminiResolution);
                  setError(null);
                }}
                className="h-9 w-full min-w-0 rounded-md border border-border-default bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {GEMINI_RESOLUTIONS.map((option) => (
                  <option key={option} value={option}>
                    {GEMINI_RESOLUTION_LABELS[option]}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="hidden sm:block" />
          )}
        </div>

        <output
          className="ph-no-capture flex min-w-0 flex-col gap-3 rounded-md border border-border-default bg-subtle p-3 text-xs text-ink"
          data-ph-no-capture
        >
          {data ? (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="min-w-0 rounded border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <Calculator size={11} strokeWidth={1.75} />
                    Image tokens
                  </p>
                  <p
                    className={`mt-0.5 font-mono text-base tabular-nums ${
                      data.selected.rejected ? "text-danger" : "text-ink"
                    }`}
                  >
                    {data.selected.rejected ? "Rejected" : formatNumber(data.selected.tokens ?? 0)}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                    {data.selected.label} · {data.selected.detail}
                  </p>
                </div>
                <div className="min-w-0 rounded border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <FileText size={11} strokeWidth={1.75} />
                    Text tokens (est.)
                  </p>
                  <p className="mt-0.5 font-mono text-base tabular-nums text-ink">
                    {data.text.hasText ? `~${formatNumber(data.text.estimatedTokens)}` : "—"}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                    {data.text.hasText
                      ? `${formatNumber(data.text.characters)} characters pasted`
                      : "Paste text to compare"}
                  </p>
                </div>
                <div className="min-w-0 rounded border border-border-default bg-surface px-2.5 py-2">
                  <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-muted">
                    <ArrowDownToLine size={11} strokeWidth={1.75} />
                    After {formatNumber(data.downsample.targetLongEdge)} px
                  </p>
                  <p className="mt-0.5 font-mono text-base tabular-nums text-ink">
                    {data.downsample.selected.rejected
                      ? "Rejected"
                      : formatNumber(data.downsample.selected.tokens ?? 0)}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                    {data.downsample.width} × {data.downsample.height} px
                    {data.downsample.deltaTokens !== null && data.downsample.deltaTokens !== 0
                      ? ` · ${data.downsample.deltaTokens > 0 ? "-" : "+"}${formatNumber(
                          Math.abs(data.downsample.deltaTokens),
                        )} tokens`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="min-w-0 rounded border border-border-default bg-surface px-2.5 py-2">
                <p className="flex items-start gap-1.5 leading-relaxed text-ink-muted">
                  <Info size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
                  <span className="min-w-0 break-words">
                    {data.selected.rejected ? (
                      data.selected.note
                    ) : data.text.hasText && data.text.cheaper ? (
                      <>
                        Selected image cost:{" "}
                        <span className="font-medium text-ink">
                          {formatNumber(data.selected.tokens ?? 0)} tokens
                        </span>
                        {data.selected.resizedWidth !== null &&
                        data.selected.resizedHeight !== null &&
                        (data.selected.resizedWidth !== data.width ||
                          data.selected.resizedHeight !== data.height)
                          ? ` (resized from ${data.width} × ${data.height} to ${data.selected.resizedWidth} × ${data.selected.resizedHeight})`
                          : ""}
                        .{" "}
                        {data.text.cheaper === "image"
                          ? `The screenshot is ~${formatNumber(data.text.differenceTokens)} tokens cheaper than the pasted text.`
                          : data.text.cheaper === "text"
                            ? `The pasted text is ~${formatNumber(data.text.differenceTokens)} estimated tokens cheaper than the screenshot.`
                            : "The image and pasted text cost the same number of tokens."}
                      </>
                    ) : (
                      <>
                        {formatNumber(data.selected.tokens ?? 0)} tokens for this image on{" "}
                        {data.selected.label}. {data.selected.note}
                      </>
                    )}
                  </span>
                </p>
              </div>
            </>
          ) : (
            <span className="flex items-start gap-2 text-ink-muted">
              <Info size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
              <span>
                Upload a screenshot or enter width and height to see exact image token counts for
                each provider.
              </span>
            </span>
          )}
        </output>

        {data && (
          <div className="min-w-0 overflow-x-auto rounded-md border border-border-default">
            <table className="w-full min-w-[460px] border-collapse text-left text-[11px]">
              <thead className="bg-subtle text-ink-muted">
                <tr>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Model
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 text-right font-medium">
                    Tokens
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    Resized to
                  </th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">
                    After {formatNumber(data.downsample.targetLongEdge)} px
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.models.map((row) => {
                  const afterRow = data.downsample.models.find((item) => item.model === row.model);
                  const isSelected = row.model === data.selectedModel;
                  return (
                    <tr
                      key={row.model}
                      className={`border-t border-border-default align-top ${
                        isSelected ? "bg-accent/5" : ""
                      }`}
                    >
                      <td className="px-2.5 py-1.5 text-ink">
                        <span className="font-medium">{row.label}</span>
                        <span className="mt-0.5 block text-[10px] text-ink-muted">
                          {row.detail}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.tokens === null ? "Rejected" : formatNumber(row.tokens)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                        {row.resizedWidth === null || row.resizedHeight === null
                          ? "—"
                          : `${row.resizedWidth} × ${row.resizedHeight}`}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono tabular-nums text-ink-muted">
                        {afterRow?.tokens === null || afterRow?.tokens === undefined
                          ? "Rejected"
                          : formatNumber(afterRow.tokens)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {downsampled && data && (
          <div
            className="ph-no-capture flex min-w-0 flex-col gap-2 rounded-md border border-border-default bg-surface p-3 sm:flex-row sm:items-center"
            data-ph-no-capture
          >
            <img
              src={downsampled.url}
              alt={`Downsampled PNG preview, ${downsampled.width} by ${downsampled.height} pixels`}
              className="ph-no-capture h-24 w-full min-w-0 rounded border border-border-default bg-subtle object-contain sm:w-36"
              data-ph-no-capture
            />
            <div className="min-w-0 flex-1">
              <p className="break-all text-xs font-medium text-ink">{downsampled.name}</p>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                {downsampled.width} × {downsampled.height} px · {formatBytes(downsampled.size)} PNG
              </p>
              <a
                href={downsampled.url}
                download={downsampled.name}
                data-ph-no-capture
                className="ph-no-capture mt-2 inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white no-underline transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Download size={14} strokeWidth={1.75} />
                Download PNG
              </a>
            </div>
          </div>
        )}

        <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
          <label htmlFor="tool-output" className="font-medium text-ink">
            Token budget report
          </label>
          <span className="font-mono text-[10px]">patch and tile math</span>
        </div>
        <textarea
          id="tool-output"
          readOnly
          value={outputText}
          spellCheck={false}
          placeholder="Upload an image or load the example to see exact token counts, the text comparison, and the downsample savings."
          className="ph-no-capture min-h-[320px] w-full min-w-0 resize-y rounded-md border border-border-default bg-subtle p-3 font-mono text-[12px] leading-6 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-ph-no-capture
        />

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Formulas follow the published Anthropic vision, OpenAI images and vision, and Gemini media
          resolution docs. Token counts are exact for image inputs; pasted text uses a local
          heuristic estimate. Rejected rows mean the provider would downscale, reject, or cap the
          input under that setting.
        </p>
      </div>
    </ToolWorkspace>
  );
}
