import { useEffect, useRef, useState, type FC } from 'react';
import { getErrorMessage } from '@snaglet/shared/utils';
import { ZoomableImage } from '../ImageViewer/ZoomableImage';
import { rawFileReader, readRawFile, svgBlobToDataUrl, type RawFileSource } from './rawFileSource';
import { WaveformIcon } from '../Icons/WaveformIcon';
import { PlaybackControls } from './PlaybackControls';
import { VideoPreview } from './VideoPreview';
import styles from './FilePreview.module.scss';

/** The raw routes answer 413 for a file over their size cap. */
const HTTP_PAYLOAD_TOO_LARGE = 413;

type PlayerState =
  | { status: 'loading' }
  | { status: 'ready'; blobUrl: string }
  | { status: 'too_large' }
  | { status: 'error'; message: string };

export const MediaPreview: FC<{
  source: RawFileSource;
  fileName: string;
  kind: 'audio' | 'video' | 'image';
}> = ({ source, fileName, kind }) => {
  const [state, setState] = useState<PlayerState>({ status: 'loading' });
  // The blob URL the webview failed to decode. Keyed by URL (and the element is
  // keyed by it too) so a late `error` from a previous file's element, e.g. when
  // its URL is revoked on a source change, can never mark the next file.
  const [failedBlobUrl, setFailedBlobUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const reader = rawFileReader(source);

  useEffect(() => {
    let canceled = false;
    let createdUrl: string | null = null;
    const controller = new AbortController();

    setState({ status: 'loading' });

    (async () => {
      try {
        const res = await readRawFile(reader, controller.signal);
        if (res.status === HTTP_PAYLOAD_TOO_LARGE) {
          if (!canceled) setState({ status: 'too_large' });
          return;
        }
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim());
        const blob = await res.blob();
        if (canceled) return;
        const isSvg = /\.svg$/i.test(fileName);
        if (kind === 'image' && isSvg) {
          if (!/^image\/svg\+xml\b/i.test(blob.type)) {
            throw new Error('Unexpected media type');
          }
          const dataUrl = await svgBlobToDataUrl(blob);
          if (canceled) return;
          setState({ status: 'ready', blobUrl: dataUrl });
          return;
        }
        // Never mint a same-origin blob URL with an active document MIME type.
        if (
          kind === 'image'
            ? !/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(blob.type)
            : !blob.type.startsWith(`${kind}/`)
        ) {
          throw new Error('Unexpected media type');
        }
        createdUrl = URL.createObjectURL(blob);
        setState({ status: 'ready', blobUrl: createdUrl });
      } catch (err) {
        // Aborted runs are silent cleanup: the newer run (or unmount) owns state.
        if (canceled || (err instanceof Error && err.name === 'AbortError')) return;
        setState({ status: 'error', message: getErrorMessage(err, `Failed to load ${kind}`) });
      }
    })();

    return () => {
      canceled = true;
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [reader, kind, fileName]);

  return (
    <div className={kind === 'audio' ? styles.mediaPlayer : styles.visualPreview}>
      <div className={styles.mediaName} title={fileName}>
        {fileName}
      </div>
      {state.status === 'loading' && (
        <div className={styles.notice} role="status">
          Loading {kind}…
        </div>
      )}
      {state.status === 'too_large' && (
        <div className={styles.notice} role="status">
          This file is too large to {kind === 'image' ? 'preview' : 'play'} here.
        </div>
      )}
      {state.status === 'error' && (
        <div className={styles.notice} role="alert">
          Could not load {kind}: {state.message}
        </div>
      )}
      {state.status === 'ready' &&
        (failedBlobUrl === state.blobUrl ? (
          <div className={styles.notice} role="alert">
            This {kind} format cannot be {kind === 'image' ? 'displayed' : 'played'} here.
          </div>
        ) : kind === 'image' ? (
          <ZoomableImage
            autoFocus
            fitPadding={24}
            alt={fileName}
            key={state.blobUrl}
            src={state.blobUrl}
            onError={() => setFailedBlobUrl(state.blobUrl)}
          />
        ) : kind === 'video' ? (
          <VideoPreview
            key={state.blobUrl}
            src={state.blobUrl}
            name={fileName}
            onError={() => setFailedBlobUrl(state.blobUrl)}
          />
        ) : (
          <>
            <div className={styles.audioArtwork}>
              <WaveformIcon />
            </div>
            <audio
              key={state.blobUrl}
              ref={audioRef}
              preload="metadata"
              src={state.blobUrl}
              aria-label={`Play ${fileName}`}
              onError={() => setFailedBlobUrl(state.blobUrl)}
            />
            <PlaybackControls mediaRef={audioRef} />
          </>
        ))}
    </div>
  );
};
