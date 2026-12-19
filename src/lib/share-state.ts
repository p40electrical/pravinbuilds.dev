const CHAIN_STORAGE_PREFIX = "tool_chain_input:";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Compresses state into a privacy-safe URL hash (#s=...) using native CompressionStream.
 * Hashes are never sent to a server.
 */
export async function encodeStateToHash<T>(state: T): Promise<string> {
  const json = JSON.stringify(state);
  const encoded = new TextEncoder().encode(json);

  let payload: Uint8Array = encoded;
  let prefix = "raw.";

  if (typeof CompressionStream !== "undefined") {
    const cs = new CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    writer.write(encoded);
    writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    payload = new Uint8Array(buf);
    prefix = "z.";
  }

  const hash = `#s=${prefix}${toBase64Url(payload)}`;
  const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
  window.history.replaceState(null, "", hash);
  return shareUrl;
}

export async function decodeStateFromHash<T>(): Promise<T | null> {
  if (typeof window === "undefined") return null;
  const hash = window.location.hash;
  if (!hash.startsWith("#s=")) return null;

  try {
    const value = hash.slice(3);
    const isCompressed = value.startsWith("z.");
    const rawStr = value.slice(isCompressed ? 2 : 4);
    const bytes = fromBase64Url(rawStr);

    let text: string;
    if (isCompressed && typeof DecompressionStream !== "undefined") {
      const ds = new DecompressionStream("deflate-raw");
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      text = await new Response(ds.readable).text();
    } else {
      text = new TextDecoder().decode(bytes);
    }
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** Pipes output directly into a downstream tool via sessionStorage (zero backend). */
export function sendToTool(targetSlug: string, payload: string): void {
  sessionStorage.setItem(`${CHAIN_STORAGE_PREFIX}${targetSlug}`, payload);
  window.location.href = `/tools/${targetSlug}/`;
}

export function hasChainedInput(currentSlug: string): boolean {
  if (typeof window === "undefined") return false;
  return sessionStorage.getItem(`${CHAIN_STORAGE_PREFIX}${currentSlug}`) !== null;
}

export function consumeChainedInput(currentSlug: string): string | null {
  if (typeof window === "undefined") return null;
  const key = `${CHAIN_STORAGE_PREFIX}${currentSlug}`;
  const value = sessionStorage.getItem(key);
  if (value !== null) sessionStorage.removeItem(key);
  return value;
}
