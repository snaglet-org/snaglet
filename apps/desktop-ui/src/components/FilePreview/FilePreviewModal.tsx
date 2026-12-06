import {
  selectedId,
  selectedPreview,
  selectedRaw,
  approveMessageFile,
} from '@desktop/utils/oneOffFile';
import { isTauriEnv } from '@desktop/utils/tauriEnv';
import { useEffect, useMemo, useState, type FC } from 'react';
import type { FileContent } from '@desktop/utils/api';
import { filesApi } from '@desktop/utils/api';
import { formatBytes, getErrorMessage, previewMediaType } from '@snaglet/shared/utils';
import { FileContentBody } from './FileContentBody';
import { PreviewModalShell } from './PreviewModalShell';
import styles from './FilePreview.module.scss';

const absolutePath = /^(?:\/|[a-z]:[\\/]|\\\\)/i;

type LoadState =
  | { status: 'loading' | 'unavailable' }
  | { status: 'loaded'; data: FileContent & { absolutePath?: string } }
  | { status: 'error'; message: string };

/**
 * Read-only file preview in a modal, opened by clicking a `file:` chip. The chip
 * carries either a linked path (server-enforced containment) or an opaque
 * desktop-only file reference. Unlinked message paths require native confirmation.
 */
type Props = { chipKey?: string; path: string; onClose: () => void };
export const FilePreviewModal: FC<Props> = (props) => (
  <FilePreview key={JSON.stringify([props.chipKey, props.path])} {...props} />
);
const FilePreview: FC<Props> = ({ path, chipKey, onClose }) => {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  const linkId = selectedId(path);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const id = linkId ?? pickedId;
  const scope = useMemo(
    () => (linkId === null && chipKey ? { chipKey, expectedPath: path } : undefined),
    [chipKey, path, linkId]
  );
  useEffect(() => {
    let canceled = false;
    setState({ status: 'loading' });
    (id !== null ? selectedPreview(id, scope) : filesApi.getContentByPath(path))
      .then(async (data) => {
        if (
          !canceled &&
          id === null &&
          scope &&
          isTauriEnv() &&
          data.reason === 'missing' &&
          absolutePath.test(path)
        ) {
          const selection = await approveMessageFile(scope);
          if (!canceled) {
            if (selection) setPickedId(selection.id);
            else setState({ status: 'unavailable' });
          }
          return;
        }
        if (!canceled) setState({ status: 'loaded', data });
      })
      .catch((err) => {
        if (!canceled)
          setState(
            id !== null || err === 'This file is unavailable.'
              ? { status: 'unavailable' }
              : { status: 'error', message: getErrorMessage(err) }
          );
      });
    return () => {
      canceled = true;
    };
  }, [path, id, chipKey, scope]);

  const displayPath =
    linkId === null ? path : state.status === 'loaded' ? state.data.absolutePath : undefined;
  const fileName =
    id !== null
      ? state.status === 'loaded'
        ? state.data.relativePath
        : 'Selected file'
      : (/^(?:[a-z]:|\\\\)/i.test(path) ? path.split(/[\\/]/) : path.split('/')).pop() || path;
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  const mime =
    extension === 'pdf'
      ? 'application/pdf'
      : extension === 'svg'
        ? 'image/svg+xml'
        : (previewMediaType(extension) ?? 'application/octet-stream');
  const rawSource = useMemo(
    () =>
      id !== null
        ? {
            kind: 'selected' as const,
            readRaw: (signal: AbortSignal) => selectedRaw(id, signal, mime, scope),
          }
        : { kind: 'path' as const, path },
    [id, mime, path, scope]
  );

  return (
    <PreviewModalShell
      title={fileName}
      fileHeader
      subtitle={displayPath}
      headerAside={
        state.status === 'loaded' ? (
          <span className={styles.badge}>{formatBytes(state.data.sizeBytes)}</span>
        ) : undefined
      }
      onClose={onClose}
    >
      {state.status === 'loading' && <div className={styles.notice}>Loading…</div>}
      {state.status === 'error' && (
        <div className={styles.notice}>Could not load file: {state.message}</div>
      )}
      {state.status === 'unavailable' && (
        <div className={styles.notice}>This file is unavailable.</div>
      )}
      {state.status === 'loaded' && (
        <FileContentBody data={state.data} fileName={fileName} rawSource={rawSource} />
      )}
    </PreviewModalShell>
  );
};
