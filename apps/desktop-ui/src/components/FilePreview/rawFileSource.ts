import { getApiUrl } from '@desktop/utils/api';

/** How a visual previewer locates a file's raw bytes: an indexed file node id,
 * or an absolute path (file: chips / filesystem search hits, which have no node
 * id). The by-path route serves only paths inside a live project's folder. */
type LinkedSource = { kind: 'id'; fileId: string } | { kind: 'path'; path: string };

/** The authenticated raw-bytes route for `source`. */
function rawFileUrl(source: LinkedSource): string {
  if (source.kind === 'id') {
    return getApiUrl(`/files/${encodeURIComponent(source.fileId)}/raw`);
  }
  const search = new URLSearchParams({ path: source.path });
  return getApiUrl(`/files/raw?${search.toString()}`);
}

/** A selected file supplies only a byte reader, not a directory or navigable URL.
 * Keep the reader stable across renders and enforce the cap at the byte source. */
export type RawFileSource =
  | LinkedSource
  | { kind: 'selected'; readRaw: (signal: AbortSignal) => Promise<Response> };

/** Stable effect dependencies even when the caller constructs a fresh descriptor. */
export function rawFileReader(
  source: RawFileSource
): string | ((signal: AbortSignal) => Promise<Response>) {
  return source.kind === 'selected' ? source.readRaw : rawFileUrl(source);
}

export function readRawFile(reader: ReturnType<typeof rawFileReader>, signal: AbortSignal) {
  return typeof reader === 'string' ? fetch(reader, { method: 'GET', signal }) : reader(signal);
}

/**
 * Encode an SVG blob into an opaque-origin data URL so SVG previews never
 * mint a same-origin blob URL carrying an active document MIME type.
 */
export async function svgBlobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}
